import { Hono, type Context } from 'hono';
import type { AppContext } from '../env';
import { generateId, sha256Hex, verifyPassword } from '../auth';
import { computeFeverApiKey } from '../md5';
import {
  MARK_UNREAD_MAX_AGE_MS,
  getArchiveCutoffMs,
  getPlanLimits,
  resolveEffectivePlan,
  type PlanTier,
  type User,
} from '../../shared/types';
import { EFFECTIVE_IS_READ_SQL } from './articles';
import { getArticleBodiesBatch } from '../content-store';
import { enforceRateLimit, getClientIp } from '../security';
import { checkFolderLimit, checkTagLimit } from '../plan-guard';
import { PlanLimitError, subscribeUserToFeedUrl } from './feeds';

export const greaderRoutes = new Hono<AppContext>();

const STATE_READING_LIST = 'user/-/state/com.google/reading-list';
const STATE_READ = 'user/-/state/com.google/read';
const STATE_STARRED = 'user/-/state/com.google/starred';
const STATE_KEPT_UNREAD = 'user/-/state/com.google/kept-unread';
const STATE_FRESH = 'user/-/state/com.google/fresh';
const ITEM_ID_PREFIX = 'tag:google.com,2005:reader/item/';

interface GReaderAuthUser {
  id: string;
  email: string;
  username: string;
  plan: PlanTier;
  archiveCutoffMs: number | null;
}

/**
 * Formats an integer SQLite `articles.rowid` as a canonical 64-bit hex Google Reader item ID.
 */
export function toLongItemId(rowid: number): string {
  return `${ITEM_ID_PREFIX}${Math.max(0, Math.floor(rowid)).toString(16).padStart(16, '0')}`;
}

/**
 * Parses any Google Reader item ID representation into a positive integer SQLite `rowid`:
 * - Long hex form: `tag:google.com,2005:reader/item/000000000000002a` -> 42
 * - 16-char padded hex form: `000000000000002a` -> 42
 * - Short hex containing a-f: `2a` -> 42
 * - Decimal form (as returned by `stream/items/ids`): `42` -> 42
 */
export function parseGReaderItemId(raw: string): number | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;

  if (trimmed.startsWith(ITEM_ID_PREFIX)) {
    const hex = trimmed.slice(ITEM_ID_PREFIX.length).trim();
    if (!/^[0-9a-fA-F]{1,16}$/.test(hex)) return null;
    const n = parseInt(hex, 16);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }

  // 16-char hex string (zero-padded or containing hex letters)
  if (/^[0-9a-fA-F]{16}$/.test(trimmed)) {
    const n = parseInt(trimmed, 16);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }

  // Short hex with explicit hex digits a-f
  if (/[a-fA-F]/.test(trimmed) && /^[0-9a-fA-F]+$/.test(trimmed)) {
    const n = parseInt(trimmed, 16);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }

  // Decimal integer (from stream/items/ids)
  if (/^\d+$/.test(trimmed)) {
    const n = Number(trimmed);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }

  return null;
}

/**
 * Normalizes any `user/<digits>/...` stream or tag identifier to canonical `user/-/...`.
 */
export function normalizeGReaderStreamId(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  return trimmed.replace(/^user\/[^/]+\//, 'user/-/');
}

function extractLabelName(streamOrTag: string): string | null {
  const norm = normalizeGReaderStreamId(streamOrTag);
  if (!norm.startsWith('user/-/label/')) return null;
  const label = norm.slice('user/-/label/'.length).trim();
  return label || null;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function computeGReaderAuthToken(userId: string, secretMaterial: string): Promise<string> {
  const sig = await sha256Hex(`greader:v1:${userId}:${secretMaterial}`);
  return `${userId}/${sig}`;
}

async function computeWriteToken(userId: string, secretMaterial: string, nowMs: number): Promise<string> {
  const bucket = Math.floor(nowMs / (30 * 60 * 1000));
  const sig = await sha256Hex(`greader:token:${userId}:${secretMaterial}:${bucket}`);
  return `${bucket.toString(36)}.${sig.slice(0, 32)}`;
}

/**
 * Extracts multi-value parameters from URL query string + POST form/URL-encoded body.
 * Google Reader clients frequently repeat keys (`i=...&i=...&a=...`).
 */
async function extractMultiParams(c: Context<AppContext>): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  const append = (key: string, value: string) => {
    const existing = map.get(key);
    if (existing) existing.push(value);
    else map.set(key, [value]);
  };

  const url = new URL(c.req.url);
  url.searchParams.forEach((value, key) => append(key, value));

  if (c.req.method === 'POST') {
    const contentType = (c.req.header('content-type') || '').toLowerCase();
    if (contentType.includes('multipart/form-data')) {
      try {
        const form = await c.req.formData();
        form.forEach((value, key) => {
          if (typeof value === 'string') append(key, value);
        });
      } catch {
        // Ignore malformed multipart
      }
    } else {
      try {
        const rawText = await c.req.text();
        if (rawText && rawText.includes('=')) {
          const sp = new URLSearchParams(rawText);
          sp.forEach((value, key) => append(key, value));
        }
      } catch {
        // Ignore empty/malformed body
      }
    }
  }

  return map;
}

function getFirstParam(params: Map<string, string[]>, ...keys: string[]): string {
  for (const k of keys) {
    const vals = params.get(k);
    if (vals && vals.length > 0 && vals[0] !== '') return vals[0];
  }
  return '';
}

function getAllParams(params: Map<string, string[]>, key: string): string[] {
  return params.get(key) ?? [];
}

/**
 * Authenticates `Authorization: GoogleLogin auth=<userId>/<sig>` header.
 * Supports tokens minted from either the user's dedicated sync password (`fever_api_key`)
 * or main account password (`password_hash`), with automatic revocation when rotated.
 */
async function authenticateGReader(
  c: Context<AppContext>
): Promise<{ user: GReaderAuthUser; secretMaterial: string } | null> {
  const authHeader = (c.req.header('authorization') || '').trim();
  const match = authHeader.match(/^GoogleLogin\s+auth=([^\s,]+)/i);
  const rawAuth = match?.[1]?.trim() || '';
  if (!rawAuth) return null;

  const slashIdx = rawAuth.indexOf('/');
  if (slashIdx <= 0) return null;
  const userId = rawAuth.slice(0, slashIdx);
  if (!userId || userId.length > 128) return null;

  const row = await c.env.DB.prepare(
    `SELECT id, email, username, plan, plan_status, plan_expires_at, fever_api_key, password_hash
     FROM users
     WHERE id = ?`
  )
    .bind(userId)
    .first<{
      id: string;
      email: string;
      username: string;
      plan: string;
      plan_status: string;
      plan_expires_at: number | null;
      fever_api_key: string | null;
      password_hash: string;
    }>();

  if (!row) return null;

  const nowMs = Date.now();
  const effectivePlan = resolveEffectivePlan(row.plan, row.plan_status, row.plan_expires_at, nowMs);
  if (!getPlanLimits(effectivePlan).allowFeverApi) {
    return null;
  }

  let matchedSecret: string | null = null;
  if (row.fever_api_key) {
    const expectedApiToken = await computeGReaderAuthToken(row.id, row.fever_api_key);
    if (constantTimeEqual(rawAuth, expectedApiToken)) {
      matchedSecret = row.fever_api_key;
    }
  }
  if (!matchedSecret && row.password_hash) {
    const expectedPwdToken = await computeGReaderAuthToken(row.id, row.password_hash);
    if (constantTimeEqual(rawAuth, expectedPwdToken)) {
      matchedSecret = row.password_hash;
    }
  }

  if (!matchedSecret) return null;

  return {
    user: {
      id: row.id,
      email: row.email,
      username: row.username,
      plan: effectivePlan,
      archiveCutoffMs: getArchiveCutoffMs(effectivePlan, nowMs),
    },
    secretMaterial: matchedSecret,
  };
}

function unauthorizedResponse(c: Context<AppContext>) {
  return c.text('Unauthorized', 401);
}

/**
 * Resolves a `feed/<url>` or `feed/<rowid>` stream identifier to a subscribed feed row.
 */
async function resolveFeedByStreamId(
  db: D1Database,
  userId: string,
  streamId: string
): Promise<{ id: string; rowid: number; url: string; title: string; site_url: string | null } | null> {
  if (!streamId.startsWith('feed/')) return null;
  const ident = streamId.slice('feed/'.length).trim();
  if (!ident) return null;

  if (/^\d+$/.test(ident)) {
    const byRowid = await db
      .prepare(
        `SELECT f.id, f.rowid, f.url, f.title, f.site_url
         FROM subscriptions s
         JOIN feeds f ON f.id = s.feed_id
         WHERE s.user_id = ? AND f.rowid = ?`
      )
      .bind(userId, Number(ident))
      .first<{ id: string; rowid: number; url: string; title: string; site_url: string | null }>();
    if (byRowid) return byRowid;
  }

  return (
    (await db
      .prepare(
        `SELECT f.id, f.rowid, f.url, f.title, f.site_url
         FROM subscriptions s
         JOIN feeds f ON f.id = s.feed_id
         WHERE s.user_id = ? AND f.url = ?`
      )
      .bind(userId, ident)
      .first<{ id: string; rowid: number; url: string; title: string; site_url: string | null }>()) ?? null
  );
}

// ---------------------------------------------------------------------------
// 1. Authentication: /accounts/ClientLogin
// ---------------------------------------------------------------------------

async function handleClientLogin(c: Context<AppContext>) {
  const ip = getClientIp(c);
  const rl = await enforceRateLimit({
    scope: 'greader:login',
    key: ip,
    maxRequests: 20,
    windowSec: 15 * 60,
    binding: c.env.RATE_LIMIT_AUTH,
    kv: c.env.CACHE_KV,
  });
  if (!rl.allowed) {
    c.header('Retry-After', String(rl.retryAfterSec));
    return c.text('Error=TooManyRequests\n', 429);
  }

  const params = await extractMultiParams(c);
  const email = getFirstParam(params, 'Email', 'email').trim().toLowerCase();
  const passwd = getFirstParam(params, 'Passwd', 'passwd', 'Password', 'password');

  if (!email || !passwd) {
    return c.text('Error=BadAuthentication\n', 403);
  }

  const row = await c.env.DB.prepare(
    `SELECT id, email, plan, plan_status, plan_expires_at, fever_api_key, password_hash, password_salt
     FROM users
     WHERE LOWER(email) = ?`
  )
    .bind(email)
    .first<{
      id: string;
      email: string;
      plan: string;
      plan_status: string;
      plan_expires_at: number | null;
      fever_api_key: string | null;
      password_hash: string;
      password_salt: string;
    }>();

  if (!row) {
    return c.text('Error=BadAuthentication\n', 403);
  }

  const nowMs = Date.now();
  const effectivePlan = resolveEffectivePlan(row.plan, row.plan_status, row.plan_expires_at, nowMs);
  if (!getPlanLimits(effectivePlan).allowFeverApi) {
    return c.text('Error=UpgradeRequired\n', 403);
  }

  let secretMaterial: string | null = null;

  // Prefer dedicated API password (`fever_api_key`) when set
  if (row.fever_api_key) {
    const candidateKey = computeFeverApiKey(row.email, passwd);
    if (constantTimeEqual(candidateKey, row.fever_api_key)) {
      secretMaterial = row.fever_api_key;
    }
  }

  // Also accept main account password so FreshRSS/Miniflux-style clients work seamlessly
  if (!secretMaterial) {
    const validMain = await verifyPassword(passwd, row.password_hash, row.password_salt);
    if (validMain) {
      secretMaterial = row.password_hash;
    }
  }

  if (!secretMaterial) {
    return c.text('Error=BadAuthentication\n', 403);
  }

  const authToken = await computeGReaderAuthToken(row.id, secretMaterial);
  return c.text(`SID=${authToken}\nLSID=null\nAuth=${authToken}\n`, 200);
}

greaderRoutes.get('/accounts/ClientLogin', handleClientLogin);
greaderRoutes.post('/accounts/ClientLogin', handleClientLogin);

// ---------------------------------------------------------------------------
// 2. Write token & User Info
// ---------------------------------------------------------------------------

greaderRoutes.get('/reader/api/0/token', async (c) => {
  const auth = await authenticateGReader(c);
  if (!auth) return unauthorizedResponse(c);
  const tok = await computeWriteToken(auth.user.id, auth.secretMaterial, Date.now());
  return c.text(tok, 200);
});

greaderRoutes.get('/reader/api/0/user-info', async (c) => {
  const auth = await authenticateGReader(c);
  if (!auth) return unauthorizedResponse(c);
  return c.json({
    userId: auth.user.id,
    userName: auth.user.username,
    userProfileId: auth.user.id,
    userEmail: auth.user.email,
  });
});

// ---------------------------------------------------------------------------
// 3. Subscriptions, Tags/Folders & Unread Counts
// ---------------------------------------------------------------------------

greaderRoutes.get('/reader/api/0/subscription/list', async (c) => {
  const auth = await authenticateGReader(c);
  if (!auth) return unauthorizedResponse(c);
  const origin = new URL(c.req.url).origin;

  const { results } = await c.env.DB.prepare(
    `SELECT s.id AS sub_id, s.custom_title, s.created_at,
            f.id AS feed_id, f.rowid AS feed_rowid, f.url, f.title, f.site_url, f.icon_url,
            fl.name AS folder_name
     FROM subscriptions s
     JOIN feeds f ON f.id = s.feed_id
     LEFT JOIN folders fl ON fl.id = s.folder_id
     WHERE s.user_id = ?
     ORDER BY s.sort_order ASC, LOWER(COALESCE(s.custom_title, f.title)) ASC`
  )
    .bind(auth.user.id)
    .all<{
      sub_id: string;
      custom_title: string | null;
      created_at: number;
      feed_id: string;
      feed_rowid: number;
      url: string;
      title: string;
      site_url: string | null;
      icon_url: string | null;
      folder_name: string | null;
    }>();

  const subscriptions = (results ?? []).map((r) => ({
    id: `feed/${r.url}`,
    title: r.custom_title || r.title,
    categories: r.folder_name
      ? [
          {
            id: `user/-/label/${r.folder_name}`,
            label: r.folder_name,
          },
        ]
      : [],
    url: r.url,
    htmlUrl: r.site_url || r.url,
    iconUrl: r.icon_url ? `${origin}/api/favicon/${encodeURIComponent(r.feed_id)}` : '',
    firstitemmsec: String(r.created_at),
  }));

  return c.json({ subscriptions });
});

greaderRoutes.get('/reader/api/0/tag/list', async (c) => {
  const auth = await authenticateGReader(c);
  if (!auth) return unauthorizedResponse(c);

  const [foldersRes, tagsRes] = await Promise.all([
    c.env.DB.prepare(
      'SELECT name FROM folders WHERE user_id = ? ORDER BY sort_order ASC, LOWER(name) ASC'
    )
      .bind(auth.user.id)
      .all<{ name: string }>(),
    c.env.DB.prepare('SELECT name FROM tags WHERE user_id = ? ORDER BY LOWER(name) ASC')
      .bind(auth.user.id)
      .all<{ name: string }>(),
  ]);

  const seen = new Set<string>();
  const tags: Array<{ id: string; type?: string }> = [
    { id: STATE_STARRED },
    { id: STATE_READING_LIST },
  ];

  for (const fl of foldersRes.results ?? []) {
    if (!seen.has(fl.name)) {
      seen.add(fl.name);
      tags.push({ id: `user/-/label/${fl.name}`, type: 'folder' });
    }
  }
  for (const tg of tagsRes.results ?? []) {
    if (!seen.has(tg.name)) {
      seen.add(tg.name);
      tags.push({ id: `user/-/label/${tg.name}`, type: 'tag' });
    }
  }

  return c.json({ tags });
});

greaderRoutes.get('/reader/api/0/unread-count', async (c) => {
  const auth = await authenticateGReader(c);
  if (!auth) return unauthorizedResponse(c);

  const cutoffSql = auth.user.archiveCutoffMs !== null ? 'AND a.published_at >= ?' : '';
  const binds: unknown[] = [auth.user.id, auth.user.id];
  if (auth.user.archiveCutoffMs !== null) binds.push(auth.user.archiveCutoffMs);

  const { results } = await c.env.DB.prepare(
    `SELECT f.url AS feed_url, fl.name AS folder_name,
            COUNT(*) AS unread_count,
            MAX(a.published_at) AS newest_ms
     FROM articles a
     JOIN subscriptions s ON s.feed_id = a.feed_id AND s.user_id = ?
     JOIN feeds f ON f.id = a.feed_id
     LEFT JOIN folders fl ON fl.id = s.folder_id
     LEFT JOIN user_articles ua ON ua.article_id = a.id AND ua.user_id = ?
     WHERE COALESCE(ua.is_muted, 0) = 0
       AND ${EFFECTIVE_IS_READ_SQL} = 0
       ${cutoffSql}
     GROUP BY f.id, fl.name`
  )
    .bind(...binds)
    .all<{
      feed_url: string;
      folder_name: string | null;
      unread_count: number;
      newest_ms: number | null;
    }>();

  let totalUnread = 0;
  let globalNewestMs = 0;
  const folderAgg = new Map<string, { count: number; newestMs: number }>();
  const unreadcounts: Array<{ id: string; count: number; newestItemTimestampUsec: string }> = [];

  for (const r of results ?? []) {
    const cnt = Number(r.unread_count || 0);
    const newestMs = Number(r.newest_ms || 0);
    totalUnread += cnt;
    if (newestMs > globalNewestMs) globalNewestMs = newestMs;

    unreadcounts.push({
      id: `feed/${r.feed_url}`,
      count: cnt,
      newestItemTimestampUsec: String(newestMs * 1000),
    });

    if (r.folder_name) {
      const prev = folderAgg.get(r.folder_name) ?? { count: 0, newestMs: 0 };
      folderAgg.set(r.folder_name, {
        count: prev.count + cnt,
        newestMs: Math.max(prev.newestMs, newestMs),
      });
    }
  }

  for (const [folderName, agg] of folderAgg.entries()) {
    unreadcounts.push({
      id: `user/-/label/${folderName}`,
      count: agg.count,
      newestItemTimestampUsec: String(agg.newestMs * 1000),
    });
  }

  unreadcounts.unshift({
    id: STATE_READING_LIST,
    count: totalUnread,
    newestItemTimestampUsec: String(globalNewestMs * 1000),
  });

  return c.json({
    max: 10000,
    unreadcounts,
  });
});

// ---------------------------------------------------------------------------
// 4. Stream Item IDs & Contents (with R2 body hydration)
// ---------------------------------------------------------------------------

interface GReaderArticleRow {
  rowid: number;
  id: string;
  feed_id: string;
  feed_url: string;
  feed_title: string;
  feed_site_url: string | null;
  folder_name: string | null;
  url: string;
  title: string;
  author: string | null;
  summary: string | null;
  has_content: number;
  has_full_content: number;
  published_at: number;
  created_at: number;
  is_read: number;
  is_starred: number;
}

async function queryStreamArticles(
  c: Context<AppContext>,
  user: GReaderAuthUser,
  options: {
    streamId: string;
    excludeTargets: string[];
    includeTargets: string[];
    limit: number;
    offset: number;
    oldestFirst: boolean;
    otSec?: number | null;
    ntSec?: number | null;
  }
): Promise<{ rows: GReaderArticleRow[]; hasMore: boolean }> {
  const normStream = normalizeGReaderStreamId(options.streamId || STATE_READING_LIST);
  const normExcludes = new Set(options.excludeTargets.map(normalizeGReaderStreamId));
  const normIncludes = new Set(options.includeTargets.map(normalizeGReaderStreamId));

  const where: string[] = ['COALESCE(ua.is_muted, 0) = 0'];
  const binds: unknown[] = [user.id, user.id];

  let isStarredStream = false;
  let joinTagName: string | null = null;

  if (normStream === STATE_STARRED || normIncludes.has(STATE_STARRED)) {
    isStarredStream = true;
    where.push('COALESCE(ua.is_starred, 0) = 1');
  } else if (normStream === STATE_READ) {
    where.push(`${EFFECTIVE_IS_READ_SQL} = 1`);
  } else if (normStream.startsWith('feed/')) {
    const feed = await resolveFeedByStreamId(c.env.DB, user.id, normStream);
    if (!feed) return { rows: [], hasMore: false };
    where.push('a.feed_id = ?');
    binds.push(feed.id);
  } else if (normStream.startsWith('user/-/label/')) {
    const label = extractLabelName(normStream);
    if (!label) return { rows: [], hasMore: false };
    // Check if label matches a Folder first, otherwise a Tag
    const folder = await c.env.DB.prepare(
      'SELECT id FROM folders WHERE user_id = ? AND name = ?'
    )
      .bind(user.id, label)
      .first<{ id: string }>();
    if (folder) {
      where.push('s.folder_id = ?');
      binds.push(folder.id);
    } else {
      joinTagName = label;
    }
  }
  // Else STATE_READING_LIST / STATE_FRESH -> all subscribed feeds

  if (normExcludes.has(STATE_READ)) {
    where.push(`${EFFECTIVE_IS_READ_SQL} = 0`);
  }
  if (normExcludes.has(STATE_STARRED)) {
    where.push('COALESCE(ua.is_starred, 0) = 0');
  }

  // Enforce archive window on non-starred streams
  if (!isStarredStream && user.archiveCutoffMs !== null) {
    where.push('a.published_at >= ?');
    binds.push(user.archiveCutoffMs);
  }

  if (options.otSec && Number.isFinite(options.otSec) && options.otSec > 0) {
    where.push('a.published_at >= ?');
    binds.push(options.otSec * 1000);
  }
  if (options.ntSec && Number.isFinite(options.ntSec) && options.ntSec > 0) {
    where.push('a.published_at <= ?');
    binds.push(options.ntSec * 1000);
  }

  let extraJoin = '';
  if (joinTagName) {
    extraJoin = `JOIN article_tags atg ON atg.article_id = a.id
                 JOIN tags tg ON tg.id = atg.tag_id AND tg.user_id = ? AND tg.name = ?`;
  }

  const subJoin = isStarredStream
    ? 'LEFT JOIN subscriptions s ON s.feed_id = a.feed_id AND s.user_id = ?'
    : 'JOIN subscriptions s ON s.feed_id = a.feed_id AND s.user_id = ?';

  const orderDir = options.oldestFirst ? 'ASC' : 'DESC';
  const fetchLimit = options.limit + 1;

  // Bind order: subJoin(user.id), ua(user.id), extraJoin?(user.id, tagName), where...
  const finalBinds: unknown[] = [user.id, user.id];
  if (joinTagName) {
    finalBinds.push(user.id, joinTagName);
  }
  finalBinds.push(...binds.slice(2), fetchLimit, options.offset);

  const { results } = await c.env.DB.prepare(
    `SELECT a.rowid, a.id, a.feed_id, f.url AS feed_url, COALESCE(s.custom_title, f.title) AS feed_title,
            f.site_url AS feed_site_url, fl.name AS folder_name,
            a.url, a.title, a.author, a.summary, a.has_content, a.has_full_content,
            a.published_at, a.created_at,
            ${EFFECTIVE_IS_READ_SQL} AS is_read,
            COALESCE(ua.is_starred, 0) AS is_starred
     FROM articles a
     ${subJoin}
     JOIN feeds f ON f.id = a.feed_id
     LEFT JOIN folders fl ON fl.id = s.folder_id
     LEFT JOIN user_articles ua ON ua.article_id = a.id AND ua.user_id = ?
     ${extraJoin}
     WHERE ${where.join(' AND ')}
     ORDER BY a.published_at ${orderDir}, a.rowid ${orderDir}
     LIMIT ? OFFSET ?`
  )
    .bind(...finalBinds)
    .all<GReaderArticleRow>();

  const all = results ?? [];
  const hasMore = all.length > options.limit;
  return {
    rows: hasMore ? all.slice(0, options.limit) : all,
    hasMore,
  };
}

async function hydrateGReaderItems(
  c: Context<AppContext>,
  userId: string,
  rows: GReaderArticleRow[]
) {
  if (rows.length === 0) return [];

  const idsNeedingBodies = rows
    .filter((r) => r.has_content || r.has_full_content)
    .map((r) => r.id);

  // Hydrate R2 bodies + custom tags in parallel
  const allArticleIds = rows.map((r) => r.id);
  const placeholders = allArticleIds.map(() => '?').join(', ');

  const [bodiesMap, tagsRes] = await Promise.all([
    idsNeedingBodies.length > 0
      ? getArticleBodiesBatch(c.env.CONTENT_BUCKET, idsNeedingBodies)
      : Promise.resolve(new Map<string, { contentHtml: string; fullContentHtml: string | null }>()),
    c.env.DB.prepare(
      `SELECT atg.article_id, t.name
       FROM article_tags atg
       JOIN tags t ON t.id = atg.tag_id
       WHERE t.user_id = ? AND atg.article_id IN (${placeholders})`
    )
      .bind(userId, ...allArticleIds)
      .all<{ article_id: string; name: string }>(),
  ]);

  const tagsByArticle = new Map<string, string[]>();
  for (const t of tagsRes.results ?? []) {
    const list = tagsByArticle.get(t.article_id) ?? [];
    list.push(t.name);
    tagsByArticle.set(t.article_id, list);
  }

  return rows.map((r) => {
    const body = bodiesMap.get(r.id);
    const html = body?.fullContentHtml || body?.contentHtml || r.summary || '';
    const pubSec = Math.floor(r.published_at / 1000);
    const categories: string[] = [STATE_READING_LIST];
    if (r.is_read) categories.push(STATE_READ);
    if (r.is_starred) categories.push(STATE_STARRED);
    if (r.folder_name) categories.push(`user/-/label/${r.folder_name}`);
    for (const tagName of tagsByArticle.get(r.id) ?? []) {
      const cat = `user/-/label/${tagName}`;
      if (!categories.includes(cat)) categories.push(cat);
    }

    return {
      id: toLongItemId(r.rowid),
      crawlTimeMsec: String(r.created_at),
      timestampUsec: String(r.published_at * 1000),
      published: pubSec,
      updated: pubSec,
      title: r.title,
      canonical: [{ href: r.url }],
      alternate: [{ href: r.url, type: 'text/html' }],
      categories,
      origin: {
        streamId: `feed/${r.feed_url}`,
        title: r.feed_title,
        htmlUrl: r.feed_site_url || r.feed_url,
      },
      summary: {
        direction: 'ltr',
        content: html,
      },
      author: r.author || '',
    };
  });
}

greaderRoutes.get('/reader/api/0/stream/items/ids', async (c) => {
  const auth = await authenticateGReader(c);
  if (!auth) return unauthorizedResponse(c);

  const params = await extractMultiParams(c);
  const streamId = getFirstParam(params, 's') || STATE_READING_LIST;
  const excludeTargets = getAllParams(params, 'xt');
  const includeTargets = getAllParams(params, 'it');
  const n = Math.max(1, Math.min(10_000, Number(getFirstParam(params, 'n')) || 1000));
  const offset = Math.max(0, Number(getFirstParam(params, 'c')) || 0);
  const oldestFirst = getFirstParam(params, 'r') === 'o';
  const otSec = Number(getFirstParam(params, 'ot')) || null;
  const ntSec = Number(getFirstParam(params, 'nt')) || null;

  const { rows, hasMore } = await queryStreamArticles(c, auth.user, {
    streamId,
    excludeTargets,
    includeTargets,
    limit: n,
    offset,
    oldestFirst,
    otSec,
    ntSec,
  });

  const itemRefs = rows.map((r) => ({
    id: String(r.rowid),
    directStreamIds: r.folder_name ? [`user/-/label/${r.folder_name}`] : [],
    timestampUsec: String(r.published_at * 1000),
  }));

  const payload: Record<string, unknown> = { itemRefs };
  if (hasMore) {
    payload.continuation = String(offset + rows.length);
  }
  return c.json(payload);
});

async function handleStreamItemsContents(c: Context<AppContext>) {
  const auth = await authenticateGReader(c);
  if (!auth) return unauthorizedResponse(c);

  const params = await extractMultiParams(c);
  const rawIds = getAllParams(params, 'i');
  const rowids: number[] = [];
  const seen = new Set<number>();
  for (const raw of rawIds) {
    const parsed = parseGReaderItemId(raw);
    if (parsed !== null && !seen.has(parsed)) {
      seen.add(parsed);
      rowids.push(parsed);
    }
    if (rowids.length >= 250) break;
  }

  if (rowids.length === 0) {
    return c.json({
      id: STATE_READING_LIST,
      updated: Math.floor(Date.now() / 1000),
      items: [],
    });
  }

  const placeholders = rowids.map(() => '?').join(', ');
  const { results } = await c.env.DB.prepare(
    `SELECT a.rowid, a.id, a.feed_id, f.url AS feed_url, COALESCE(s.custom_title, f.title) AS feed_title,
            f.site_url AS feed_site_url, fl.name AS folder_name,
            a.url, a.title, a.author, a.summary, a.has_content, a.has_full_content,
            a.published_at, a.created_at,
            ${EFFECTIVE_IS_READ_SQL} AS is_read,
            COALESCE(ua.is_starred, 0) AS is_starred
     FROM articles a
     JOIN feeds f ON f.id = a.feed_id
     LEFT JOIN subscriptions s ON s.feed_id = a.feed_id AND s.user_id = ?
     LEFT JOIN folders fl ON fl.id = s.folder_id
     LEFT JOIN user_articles ua ON ua.article_id = a.id AND ua.user_id = ?
     WHERE a.rowid IN (${placeholders})
       AND (s.id IS NOT NULL OR COALESCE(ua.is_starred, 0) = 1)`
  )
    .bind(auth.user.id, auth.user.id, ...rowids)
    .all<GReaderArticleRow>();

  const byRowid = new Map((results ?? []).map((r) => [r.rowid, r]));
  const ordered = rowids.map((rid) => byRowid.get(rid)).filter((r): r is GReaderArticleRow => Boolean(r));
  const items = await hydrateGReaderItems(c, auth.user.id, ordered);

  return c.json({
    id: STATE_READING_LIST,
    updated: Math.floor(Date.now() / 1000),
    items,
  });
}

greaderRoutes.get('/reader/api/0/stream/items/contents', handleStreamItemsContents);
greaderRoutes.post('/reader/api/0/stream/items/contents', handleStreamItemsContents);

async function handleStreamContents(c: Context<AppContext>, streamFromPath: string) {
  const auth = await authenticateGReader(c);
  if (!auth) return unauthorizedResponse(c);

  const params = await extractMultiParams(c);
  const streamId = streamFromPath || getFirstParam(params, 's') || STATE_READING_LIST;
  const excludeTargets = getAllParams(params, 'xt');
  const includeTargets = getAllParams(params, 'it');
  const n = Math.max(1, Math.min(250, Number(getFirstParam(params, 'n')) || 50));
  const offset = Math.max(0, Number(getFirstParam(params, 'c')) || 0);
  const oldestFirst = getFirstParam(params, 'r') === 'o';
  const otSec = Number(getFirstParam(params, 'ot')) || null;
  const ntSec = Number(getFirstParam(params, 'nt')) || null;

  const { rows, hasMore } = await queryStreamArticles(c, auth.user, {
    streamId,
    excludeTargets,
    includeTargets,
    limit: n,
    offset,
    oldestFirst,
    otSec,
    ntSec,
  });

  const items = await hydrateGReaderItems(c, auth.user.id, rows);
  const payload: Record<string, unknown> = {
    id: normalizeGReaderStreamId(streamId),
    updated: Math.floor(Date.now() / 1000),
    items,
  };
  if (hasMore) {
    payload.continuation = String(offset + rows.length);
  }
  return c.json(payload);
}

greaderRoutes.get('/reader/api/0/stream/contents', (c) => handleStreamContents(c, ''));
greaderRoutes.get('/reader/api/0/stream/contents/*', (c) => {
  const fullPath = new URL(c.req.url).pathname;
  const marker = '/reader/api/0/stream/contents/';
  const idx = fullPath.indexOf(marker);
  const encodedStream = idx >= 0 ? fullPath.slice(idx + marker.length) : '';
  let decoded = encodedStream;
  try {
    decoded = decodeURIComponent(encodedStream);
  } catch {
    // Keep raw if malformed percent-encoding
  }
  return handleStreamContents(c, decoded);
});

// ---------------------------------------------------------------------------
// 5. Two-way Write Mutations: edit-tag & mark-all-as-read
// ---------------------------------------------------------------------------

greaderRoutes.post('/reader/api/0/edit-tag', async (c) => {
  const auth = await authenticateGReader(c);
  if (!auth) return unauthorizedResponse(c);

  const params = await extractMultiParams(c);
  const rawIds = getAllParams(params, 'i');
  const addTags = getAllParams(params, 'a').map(normalizeGReaderStreamId);
  const removeTags = getAllParams(params, 'r').map(normalizeGReaderStreamId);

  const rowids: number[] = [];
  const seen = new Set<number>();
  for (const raw of rawIds) {
    const parsed = parseGReaderItemId(raw);
    if (parsed !== null && !seen.has(parsed)) {
      seen.add(parsed);
      rowids.push(parsed);
    }
    if (rowids.length >= 250) break;
  }

  if (rowids.length === 0) {
    return c.text('OK', 200);
  }

  const nowMs = Date.now();
  const placeholders = rowids.map(() => '?').join(', ');
  const { results } = await c.env.DB.prepare(
    `SELECT a.rowid, a.id, a.published_at, ${EFFECTIVE_IS_READ_SQL} AS is_read
     FROM articles a
     LEFT JOIN subscriptions s ON s.feed_id = a.feed_id AND s.user_id = ?
     LEFT JOIN user_articles ua ON ua.article_id = a.id AND ua.user_id = ?
     WHERE a.rowid IN (${placeholders})`
  )
    .bind(auth.user.id, auth.user.id, ...rowids)
    .all<{ rowid: number; id: string; published_at: number; is_read: number }>();

  const articles = results ?? [];
  if (articles.length === 0) {
    return c.text('OK', 200);
  }

  const addSet = new Set(addTags);
  const removeSet = new Set(removeTags);
  const stmts: D1PreparedStatement[] = [];

  const markRead = addSet.has(STATE_READ);
  const markUnread = removeSet.has(STATE_READ) || addSet.has(STATE_KEPT_UNREAD);
  const markStarred = addSet.has(STATE_STARRED);
  const markUnstarred = removeSet.has(STATE_STARRED);

  for (const art of articles) {
    const lockedOldRead =
      Boolean(art.is_read) && nowMs - art.published_at >= MARK_UNREAD_MAX_AGE_MS;
    const applyUnread = !markRead && markUnread && !lockedOldRead;

    if (markRead) {
      stmts.push(
        c.env.DB.prepare(
          `INSERT INTO user_articles (user_id, article_id, is_read, read_at)
           VALUES (?, ?, 1, ?)
           ON CONFLICT(user_id, article_id) DO UPDATE SET
             is_read = 1,
             read_at = COALESCE(user_articles.read_at, excluded.read_at)`
        ).bind(auth.user.id, art.id, nowMs)
      );
    } else if (applyUnread) {
      stmts.push(
        c.env.DB.prepare(
          `INSERT INTO user_articles (user_id, article_id, is_read, read_at)
           VALUES (?, ?, 0, NULL)
           ON CONFLICT(user_id, article_id) DO UPDATE SET
             is_read = 0,
             read_at = NULL`
        ).bind(auth.user.id, art.id)
      );
    }

    if (markStarred || markUnstarred) {
      const isStarred = markStarred ? 1 : 0;
      const effectiveRead = markRead ? 1 : applyUnread ? 0 : art.is_read ? 1 : 0;
      stmts.push(
        c.env.DB.prepare(
          `INSERT INTO user_articles (user_id, article_id, is_read, is_starred, starred_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(user_id, article_id) DO UPDATE SET
             is_starred = excluded.is_starred,
             starred_at = CASE WHEN excluded.is_starred = 1 THEN excluded.starred_at ELSE NULL END`
        ).bind(auth.user.id, art.id, effectiveRead, isStarred, isStarred ? nowMs : null)
      );
    }
  }

  // Handle custom user labels (`user/-/label/<tagName>`) -> Wellspring Tags
  const labelsToAdd = addTags.map(extractLabelName).filter((v): v is string => Boolean(v));
  const labelsToRemove = removeTags.map(extractLabelName).filter((v): v is string => Boolean(v));

  const stubUser = { id: auth.user.id, plan: auth.user.plan } as User;

  for (const labelName of labelsToAdd) {
    let tag = await c.env.DB.prepare('SELECT id FROM tags WHERE user_id = ? AND name = ?')
      .bind(auth.user.id, labelName)
      .first<{ id: string }>();

    if (!tag) {
      const limitViolation = await checkTagLimit(c.env.DB, stubUser);
      if (!limitViolation) {
        const tagId = generateId();
        await c.env.DB.prepare(
          'INSERT INTO tags (id, user_id, name, color, created_at) VALUES (?, ?, ?, ?, ?)'
        )
          .bind(tagId, auth.user.id, labelName, '#0d9488', nowMs)
          .run();
        tag = { id: tagId };
      }
    }
    if (tag) {
      for (const art of articles) {
        stmts.push(
          c.env.DB.prepare(
            'INSERT OR IGNORE INTO article_tags (article_id, tag_id, created_at) VALUES (?, ?, ?)'
          ).bind(art.id, tag.id, nowMs)
        );
      }
    }
  }

  for (const labelName of labelsToRemove) {
    const tag = await c.env.DB.prepare('SELECT id FROM tags WHERE user_id = ? AND name = ?')
      .bind(auth.user.id, labelName)
      .first<{ id: string }>();
    if (tag) {
      for (const art of articles) {
        stmts.push(
          c.env.DB.prepare('DELETE FROM article_tags WHERE article_id = ? AND tag_id = ?').bind(
            art.id,
            tag.id
          )
        );
      }
    }
  }

  if (stmts.length > 0) {
    await c.env.DB.batch(stmts);
  }

  return c.text('OK', 200);
});

greaderRoutes.post('/reader/api/0/mark-all-as-read', async (c) => {
  const auth = await authenticateGReader(c);
  if (!auth) return unauthorizedResponse(c);

  const params = await extractMultiParams(c);
  const rawStream = getFirstParam(params, 's') || STATE_READING_LIST;
  const normStream = normalizeGReaderStreamId(rawStream);
  const rawTs = Number(getFirstParam(params, 'ts'));
  const nowMs = Date.now();
  // `ts` in Google Reader is microseconds; some clients pass seconds or milliseconds
  let cutoffMs = nowMs;
  if (Number.isFinite(rawTs) && rawTs > 0) {
    if (rawTs > 1e14) cutoffMs = Math.floor(rawTs / 1000); // microseconds
    else if (rawTs > 1e11) cutoffMs = Math.floor(rawTs); // milliseconds
    else cutoffMs = Math.floor(rawTs * 1000); // seconds
  }

  if (normStream === STATE_READING_LIST || normStream === STATE_FRESH) {
    await c.env.DB.batch([
      c.env.DB.prepare(
        `UPDATE subscriptions
         SET marked_all_read_at = MAX(COALESCE(marked_all_read_at, 0), ?)
         WHERE user_id = ?`
      ).bind(cutoffMs, auth.user.id),
      c.env.DB.prepare(
        `UPDATE user_articles
         SET is_read = 1, read_at = COALESCE(read_at, ?)
         WHERE user_id = ? AND is_read = 0
           AND article_id IN (
             SELECT a.id FROM articles a
             JOIN subscriptions s ON s.feed_id = a.feed_id AND s.user_id = ?
             WHERE a.published_at <= ?
           )`
      ).bind(nowMs, auth.user.id, auth.user.id, cutoffMs),
    ]);
  } else if (normStream.startsWith('feed/')) {
    const feed = await resolveFeedByStreamId(c.env.DB, auth.user.id, normStream);
    if (feed) {
      await c.env.DB.batch([
        c.env.DB.prepare(
          `UPDATE subscriptions
           SET marked_all_read_at = MAX(COALESCE(marked_all_read_at, 0), ?)
           WHERE user_id = ? AND feed_id = ?`
        ).bind(cutoffMs, auth.user.id, feed.id),
        c.env.DB.prepare(
          `UPDATE user_articles
           SET is_read = 1, read_at = COALESCE(read_at, ?)
           WHERE user_id = ? AND is_read = 0
             AND article_id IN (SELECT id FROM articles WHERE feed_id = ? AND published_at <= ?)`
        ).bind(nowMs, auth.user.id, feed.id, cutoffMs),
      ]);
    }
  } else if (normStream.startsWith('user/-/label/')) {
    const labelName = extractLabelName(normStream);
    if (labelName) {
      const folder = await c.env.DB.prepare(
        'SELECT id FROM folders WHERE user_id = ? AND name = ?'
      )
        .bind(auth.user.id, labelName)
        .first<{ id: string }>();
      if (folder) {
        await c.env.DB.batch([
          c.env.DB.prepare(
            `UPDATE subscriptions
             SET marked_all_read_at = MAX(COALESCE(marked_all_read_at, 0), ?)
             WHERE user_id = ? AND folder_id = ?`
          ).bind(cutoffMs, auth.user.id, folder.id),
          c.env.DB.prepare(
            `UPDATE user_articles
             SET is_read = 1, read_at = COALESCE(read_at, ?)
             WHERE user_id = ? AND is_read = 0
               AND article_id IN (
                 SELECT a.id FROM articles a
                 JOIN subscriptions s ON s.feed_id = a.feed_id AND s.user_id = ? AND s.folder_id = ?
                 WHERE a.published_at <= ?
               )`
          ).bind(nowMs, auth.user.id, auth.user.id, folder.id, cutoffMs),
        ]);
      }
    }
  }

  return c.text('OK', 200);
});

// ---------------------------------------------------------------------------
// 6. Subscription & Folder Management: subscription/edit, quickadd, rename/disable-tag
// ---------------------------------------------------------------------------

async function ensureFolderByName(
  db: D1Database,
  user: User,
  name: string
): Promise<string | null> {
  const trimmed = name.trim();
  if (!trimmed) return null;
  const existing = await db
    .prepare('SELECT id FROM folders WHERE user_id = ? AND name = ?')
    .bind(user.id, trimmed)
    .first<{ id: string }>();
  if (existing) return existing.id;

  const limitViolation = await checkFolderLimit(db, user);
  if (limitViolation) return null;

  const maxRow = await db
    .prepare('SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM folders WHERE user_id = ?')
    .bind(user.id)
    .first<{ max_order: number }>();

  const id = generateId();
  await db
    .prepare(
      'INSERT INTO folders (id, user_id, name, sort_order, created_at) VALUES (?, ?, ?, ?, ?)'
    )
    .bind(id, user.id, trimmed, (maxRow?.max_order ?? -1) + 1, Date.now())
    .run();
  return id;
}

greaderRoutes.post('/reader/api/0/subscription/edit', async (c) => {
  const auth = await authenticateGReader(c);
  if (!auth) return unauthorizedResponse(c);

  const params = await extractMultiParams(c);
  const action = getFirstParam(params, 'ac').trim().toLowerCase();
  const streamId = getFirstParam(params, 's').trim();
  const title = getFirstParam(params, 't').trim();
  const addLabel = extractLabelName(getFirstParam(params, 'a'));
  const removeLabel = extractLabelName(getFirstParam(params, 'r'));

  const stubUser = {
    id: auth.user.id,
    email: auth.user.email,
    username: auth.user.username,
    plan: auth.user.plan,
  } as User;

  if (action === 'subscribe') {
    const feedUrl = streamId.startsWith('feed/') ? streamId.slice('feed/'.length).trim() : streamId;
    if (!feedUrl) return c.text('Missing feed URL', 400);
    try {
      const folderId = addLabel ? await ensureFolderByName(c.env.DB, stubUser, addLabel) : null;
      await subscribeUserToFeedUrl(
        c.env.DB,
        stubUser,
        feedUrl,
        folderId,
        title || null,
        c.env.CONTENT_BUCKET
      );
      return c.text('OK', 200);
    } catch (err) {
      if (err instanceof PlanLimitError) {
        return c.text(err.violation.message, 403);
      }
      return c.text(err instanceof Error ? err.message : 'Subscription failed', 400);
    }
  }

  if (action === 'unsubscribe') {
    const feed = await resolveFeedByStreamId(c.env.DB, auth.user.id, streamId);
    if (feed) {
      await c.env.DB.prepare('DELETE FROM subscriptions WHERE user_id = ? AND feed_id = ?')
        .bind(auth.user.id, feed.id)
        .run();
    }
    return c.text('OK', 200);
  }

  if (action === 'edit') {
    const feed = await resolveFeedByStreamId(c.env.DB, auth.user.id, streamId);
    if (!feed) return c.text('Feed not found', 404);

    const updates: string[] = [];
    const binds: unknown[] = [];

    if (params.has('t')) {
      updates.push('custom_title = ?');
      binds.push(title || null);
    }
    if (addLabel) {
      const folderId = await ensureFolderByName(c.env.DB, stubUser, addLabel);
      if (folderId) {
        updates.push('folder_id = ?');
        binds.push(folderId);
      }
    } else if (removeLabel) {
      const folder = await c.env.DB.prepare(
        'SELECT id FROM folders WHERE user_id = ? AND name = ?'
      )
        .bind(auth.user.id, removeLabel)
        .first<{ id: string }>();
      if (folder) {
        updates.push('folder_id = CASE WHEN folder_id = ? THEN NULL ELSE folder_id END');
        binds.push(folder.id);
      }
    }

    if (updates.length > 0) {
      binds.push(auth.user.id, feed.id);
      await c.env.DB.prepare(
        `UPDATE subscriptions SET ${updates.join(', ')} WHERE user_id = ? AND feed_id = ?`
      )
        .bind(...binds)
        .run();
    }
    return c.text('OK', 200);
  }

  return c.text('Unsupported action', 400);
});

greaderRoutes.post('/reader/api/0/subscription/quickadd', async (c) => {
  const auth = await authenticateGReader(c);
  if (!auth) return unauthorizedResponse(c);

  const params = await extractMultiParams(c);
  const queryUrl = getFirstParam(params, 'quickadd').trim();
  if (!queryUrl) return c.text('Missing quickadd URL', 400);

  const stubUser = {
    id: auth.user.id,
    email: auth.user.email,
    username: auth.user.username,
    plan: auth.user.plan,
  } as User;

  try {
    const res = await subscribeUserToFeedUrl(
      c.env.DB,
      stubUser,
      queryUrl,
      null,
      null,
      c.env.CONTENT_BUCKET
    );
    const feedRow = await c.env.DB.prepare('SELECT url FROM feeds WHERE id = ?')
      .bind(res.feedId)
      .first<{ url: string }>();
    return c.json({
      query: queryUrl,
      numResults: 1,
      streamId: `feed/${feedRow?.url || queryUrl}`,
    });
  } catch (err) {
    if (err instanceof PlanLimitError) {
      return c.text(err.violation.message, 403);
    }
    return c.text(err instanceof Error ? err.message : 'Subscription failed', 400);
  }
});

greaderRoutes.post('/reader/api/0/rename-tag', async (c) => {
  const auth = await authenticateGReader(c);
  if (!auth) return unauthorizedResponse(c);

  const params = await extractMultiParams(c);
  const oldLabel = extractLabelName(getFirstParam(params, 's'));
  const newLabel = extractLabelName(getFirstParam(params, 'dest'));
  if (!oldLabel || !newLabel) return c.text('Invalid tag label', 400);

  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE folders SET name = ? WHERE user_id = ? AND name = ?').bind(
      newLabel,
      auth.user.id,
      oldLabel
    ),
    c.env.DB.prepare('UPDATE tags SET name = ? WHERE user_id = ? AND name = ?').bind(
      newLabel,
      auth.user.id,
      oldLabel
    ),
  ]);

  return c.text('OK', 200);
});

greaderRoutes.post('/reader/api/0/disable-tag', async (c) => {
  const auth = await authenticateGReader(c);
  if (!auth) return unauthorizedResponse(c);

  const params = await extractMultiParams(c);
  const label = extractLabelName(getFirstParam(params, 's'));
  if (!label) return c.text('Invalid tag label', 400);

  const folder = await c.env.DB.prepare('SELECT id FROM folders WHERE user_id = ? AND name = ?')
    .bind(auth.user.id, label)
    .first<{ id: string }>();
  if (folder) {
    await c.env.DB.batch([
      c.env.DB.prepare('UPDATE subscriptions SET folder_id = NULL WHERE user_id = ? AND folder_id = ?').bind(
        auth.user.id,
        folder.id
      ),
      c.env.DB.prepare('DELETE FROM folders WHERE id = ? AND user_id = ?').bind(
        folder.id,
        auth.user.id
      ),
    ]);
  }

  await c.env.DB.prepare('DELETE FROM tags WHERE user_id = ? AND name = ?')
    .bind(auth.user.id, label)
    .run();

  return c.text('OK', 200);
});
