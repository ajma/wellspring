import { Hono } from 'hono';
import type { AppContext } from '../env';
import { generateId, requireAuth } from '../auth';
import { enforceRateLimit } from '../security';
import {
  assertSafeFeedUrl,
  refreshFeedById,
  resolveAndFetchFeed,
  runWithConcurrency,
  upsertFeedAndArticles,
} from '../feeds-service';
import { generateOpml, parseOpml } from '../opml';
import { buildNewsletterAddress, getNewsletterEmailDomain } from '../newsletters';
import { proxyFeedIconUrl } from './favicon';
import {
  STARTER_FEEDS,
  getArchiveCutoffMs,
  getPlanLimits,
  sanitizeFolderIcon,
  type Folder,
  type PlanTier,
  type SavedSearch,
  type SidebarSnapshot,
  type Subscription,
  type Tag,
  type User,
  type ViewMode,
} from '../../shared/types';
import { buildFtsQuery } from '../search';
import {
  checkFeedLimit,
  checkFolderLimit,
  planLimitResponse,
  type PlanLimitViolation,
} from '../plan-guard';
import { EFFECTIVE_IS_READ_SQL } from './articles';

export const feedRoutes = new Hono<AppContext>();

feedRoutes.use('*', requireAuth);

export async function getSidebarSnapshot(
  db: D1Database,
  userId: string,
  plan: PlanTier = 'free',
  newsletterDomain = 'wellspring.app'
): Promise<SidebarSnapshot> {
  const now = Date.now();
  const todayStart = now - 24 * 60 * 60 * 1000;
  const limits = getPlanLimits(plan);
  const archiveCutoff = getArchiveCutoffMs(plan, now);

  const unreadWhere = archiveCutoff !== null ? 'AND a.published_at >= ?' : '';
  const unreadBinds: unknown[] = archiveCutoff !== null ? [userId, archiveCutoff] : [userId];

  const tagsQuery = limits.retainSavedAfterUnsubscribe
    ? db
        .prepare(
          `SELECT t.id, t.name, t.color, t.view_mode, COUNT(at.article_id) AS article_count
           FROM tags t
           LEFT JOIN article_tags at ON at.tag_id = t.id AND at.user_id = t.user_id
           WHERE t.user_id = ?
           GROUP BY t.id
           ORDER BY t.name ASC`
        )
        .bind(userId)
    : db
        .prepare(
          `SELECT t.id, t.name, t.color, t.view_mode, COUNT(s.id) AS article_count
           FROM tags t
           LEFT JOIN article_tags at ON at.tag_id = t.id AND at.user_id = t.user_id
           LEFT JOIN articles a ON a.id = at.article_id
           LEFT JOIN subscriptions s ON s.feed_id = a.feed_id AND s.user_id = t.user_id
           WHERE t.user_id = ?
           GROUP BY t.id
           ORDER BY t.name ASC`
        )
        .bind(userId);

  const savedCountsQuery = limits.retainSavedAfterUnsubscribe
    ? db
        .prepare(
          `SELECT
             COALESCE(SUM(CASE WHEN ua.is_starred = 1 THEN 1 ELSE 0 END), 0) AS starred_count,
             COALESCE(SUM(CASE WHEN ua.is_read_later = 1 THEN 1 ELSE 0 END), 0) AS read_later_count
           FROM user_articles ua
           JOIN articles a ON a.id = ua.article_id
           WHERE ua.user_id = ? AND (ua.is_starred = 1 OR ua.is_read_later = 1)`
        )
        .bind(userId)
    : db
        .prepare(
          `SELECT
             COALESCE(SUM(CASE WHEN ua.is_starred = 1 THEN 1 ELSE 0 END), 0) AS starred_count,
             COALESCE(SUM(CASE WHEN ua.is_read_later = 1 THEN 1 ELSE 0 END), 0) AS read_later_count
           FROM user_articles ua
           JOIN articles a ON a.id = ua.article_id
           JOIN subscriptions s ON s.feed_id = a.feed_id AND s.user_id = ua.user_id
           WHERE ua.user_id = ? AND (ua.is_starred = 1 OR ua.is_read_later = 1)`
        )
        .bind(userId);

  const [foldersRes, subsRes, unreadByFeedRes, tagsRes, savedSearchesRes, savedCountsRes, todayCountRes] = await Promise.all([
    db
      .prepare(
        `SELECT id, name, icon, sort_order, collapsed, view_mode
         FROM folders
         WHERE user_id = ?
         ORDER BY sort_order ASC, name ASC`
      )
      .bind(userId)
      .all<{
        id: string;
        name: string;
        icon: string | null;
        sort_order: number;
        collapsed: number;
        view_mode: string | null;
      }>(),
    db
      .prepare(
        `SELECT
           s.id, s.feed_id, s.folder_id, s.custom_title, s.view_mode, s.sort_order, s.always_extract,
           f.title AS feed_title, f.kind AS feed_kind, f.url, f.site_url, f.description, f.icon_url,
           f.last_fetched_at, f.last_error,
           ni.local_part AS newsletter_local_part, ni.paused AS newsletter_paused
         FROM subscriptions s
         JOIN feeds f ON f.id = s.feed_id
         LEFT JOIN newsletter_inboxes ni ON ni.feed_id = f.id AND ni.user_id = s.user_id
         WHERE s.user_id = ?
         ORDER BY s.sort_order ASC, COALESCE(s.custom_title, f.title) ASC`
      )
      .bind(userId)
      .all<{
        id: string;
        feed_id: string;
        folder_id: string | null;
        custom_title: string | null;
        view_mode: string | null;
        sort_order: number;
        always_extract: number;
        feed_title: string;
        feed_kind?: string | null;
        url: string;
        site_url: string | null;
        description: string | null;
        icon_url: string | null;
        last_fetched_at: number | null;
        last_error: string | null;
        newsletter_local_part?: string | null;
        newsletter_paused?: number | null;
      }>(),
    db
      .prepare(
        `SELECT a.feed_id, COUNT(*) AS unread_count
         FROM subscriptions s
         JOIN articles a ON a.feed_id = s.feed_id
         LEFT JOIN user_articles ua ON ua.article_id = a.id AND ua.user_id = s.user_id
         WHERE s.user_id = ?
           AND ${EFFECTIVE_IS_READ_SQL} = 0
           AND COALESCE(ua.is_muted, 0) = 0
           ${unreadWhere}
         GROUP BY a.feed_id`
      )
      .bind(...unreadBinds)
      .all<{ feed_id: string; unread_count: number }>(),
    tagsQuery.all<{
      id: string;
      name: string;
      color: string;
      view_mode: string | null;
      article_count: number;
    }>(),
    db
      .prepare(
        `SELECT id, name, query, view_mode, created_at
         FROM saved_searches
         WHERE user_id = ?
         ORDER BY name ASC`
      )
      .bind(userId)
      .all<{
        id: string;
        name: string;
        query: string;
        view_mode: string | null;
        created_at: number;
      }>(),
    savedCountsQuery.first<{ starred_count: number; read_later_count: number }>(),
    db
      .prepare(
        `SELECT COUNT(*) AS today_count
         FROM articles a
         JOIN subscriptions s ON s.feed_id = a.feed_id AND s.user_id = ?
         LEFT JOIN user_articles ua ON ua.article_id = a.id AND ua.user_id = ?
         WHERE a.published_at >= ? AND COALESCE(ua.is_muted, 0) = 0`
      )
      .bind(userId, userId, todayStart)
      .first<{ today_count: number }>(),
  ]);

  const unreadByFeed = new Map<string, number>();
  for (const row of unreadByFeedRes.results ?? []) {
    unreadByFeed.set(row.feed_id, Number(row.unread_count || 0));
  }

  let allUnread = 0;
  const subscriptions: Subscription[] = (subsRes.results ?? []).map((r) => {
    const unreadCount = unreadByFeed.get(r.feed_id) ?? 0;
    allUnread += unreadCount;
    const kind = r.feed_kind === 'newsletter' || r.url.startsWith('newsletter://') ? 'newsletter' : 'rss';
    const newsletterAddress = r.newsletter_local_part
      ? buildNewsletterAddress(r.newsletter_local_part, newsletterDomain)
      : null;
    return {
      id: r.id,
      feedId: r.feed_id,
      folderId: r.folder_id,
      title: r.custom_title || r.feed_title,
      customTitle: r.custom_title,
      kind,
      newsletterAddress,
      newsletterPaused: Boolean(r.newsletter_paused),
      url: r.url,
      siteUrl: r.site_url,
      description: r.description,
      iconUrl: proxyFeedIconUrl(r.feed_id, r.icon_url),
      viewMode: (r.view_mode as ViewMode | null) || null,
      sortOrder: Number(r.sort_order || 0),
      alwaysExtract: Boolean(r.always_extract),
      lastFetchedAt: r.last_fetched_at,
      lastError: r.last_error,
      unreadCount,
    };
  });

  const folderUnread = new Map<string, number>();
  for (const sub of subscriptions) {
    if (sub.folderId) {
      folderUnread.set(sub.folderId, (folderUnread.get(sub.folderId) ?? 0) + sub.unreadCount);
    }
  }

  const folders: Folder[] = (foldersRes.results ?? []).map((f) => ({
    id: f.id,
    name: f.name,
    icon: f.icon || null,
    sortOrder: f.sort_order,
    collapsed: Boolean(f.collapsed),
    viewMode: (f.view_mode as ViewMode | null) || null,
    unreadCount: folderUnread.get(f.id) ?? 0,
  }));

  const tags: Tag[] = (tagsRes.results ?? []).map((t) => ({
    id: t.id,
    name: t.name,
    color: t.color,
    viewMode: (t.view_mode as ViewMode | null) || null,
    articleCount: Number(t.article_count || 0),
  }));

  const rawSavedSearches = savedSearchesRes.results ?? [];
  const savedSearches: SavedSearch[] = await Promise.all(
    rawSavedSearches.map(async (ss) => {
      const ftsQuery = buildFtsQuery(ss.query);
      const pattern = `%${ss.query.toLowerCase()}%`;
      let cnt = 0;
      if (ftsQuery) {
        const binds: unknown[] =
          archiveCutoff !== null
            ? [userId, userId, ftsQuery, pattern, archiveCutoff]
            : [userId, userId, ftsQuery, pattern];
        const row = await db
          .prepare(
            `SELECT COUNT(*) AS cnt
             FROM articles a
             JOIN subscriptions s ON s.feed_id = a.feed_id AND s.user_id = ?
             JOIN feeds f ON f.id = a.feed_id
             LEFT JOIN user_articles ua ON ua.article_id = a.id AND ua.user_id = ?
             WHERE ${EFFECTIVE_IS_READ_SQL} = 0
               AND COALESCE(ua.is_muted, 0) = 0
               AND (a.rowid IN (SELECT rowid FROM articles_fts WHERE articles_fts MATCH ?) OR LOWER(COALESCE(s.custom_title, f.title)) LIKE ?)
               ${unreadWhere}`
          )
          .bind(...binds)
          .first<{ cnt: number }>();
        cnt = Number(row?.cnt || 0);
      }
      return {
        id: ss.id,
        name: ss.name,
        query: ss.query,
        viewMode: (ss.view_mode as ViewMode | null) || null,
        unreadCount: cnt,
        createdAt: ss.created_at,
      };
    })
  );

  return {
    folders,
    subscriptions,
    tags,
    savedSearches,
    counts: {
      allUnread,
      starred: Number(savedCountsRes?.starred_count || 0),
      readLater: Number(savedCountsRes?.read_later_count || 0),
      today: Number(todayCountRes?.today_count || 0),
    },
  };
}

feedRoutes.get('/sidebar', async (c) => {
  const user = c.get('user');
  const snapshot = await getSidebarSnapshot(c.env.DB, user.id, user.plan, getNewsletterEmailDomain(c.env));
  return c.json(snapshot);
});

export class PlanLimitError extends Error {
  violation: PlanLimitViolation;
  constructor(violation: PlanLimitViolation) {
    super(violation.message);
    this.violation = violation;
  }
}

export async function ensureFolder(
  db: D1Database,
  user: User,
  folderName: string,
  icon?: string | null
): Promise<string> {
  const trimmed = folderName.trim();
  const safeIcon = sanitizeFolderIcon(icon);
  const existing = await db
    .prepare('SELECT id FROM folders WHERE user_id = ? AND name = ?')
    .bind(user.id, trimmed)
    .first<{ id: string }>();
  if (existing) return existing.id;

  const violation = await checkFolderLimit(db, user);
  if (violation) {
    throw new PlanLimitError(violation);
  }

  const id = generateId();
  await db
    .prepare(
      'INSERT INTO folders (id, user_id, name, icon, sort_order, collapsed, created_at) VALUES (?, ?, ?, ?, 0, 0, ?)'
    )
    .bind(id, user.id, trimmed, safeIcon, Date.now())
    .run();
  return id;
}

export async function subscribeUserToFeedUrl(
  db: D1Database,
  user: User,
  inputUrl: string,
  folderId: string | null,
  customTitle?: string | null,
  contentBucket?: R2Bucket
): Promise<{ subscriptionId: string; feedId: string; title: string; newArticlesCount: number }> {
  const safeInputUrl = assertSafeFeedUrl(inputUrl, true);
  const now = Date.now();
  const cooldownMs = getPlanLimits(user.plan).cronPollIntervalMs;

  // Anti-amplification guard: if this exact feed URL already exists and was fetched recently,
  // reuse it directly from D1 without re-fetching the upstream publisher.
  const cachedFeed = await db
    .prepare('SELECT id, title, last_fetched_at FROM feeds WHERE url = ?')
    .bind(safeInputUrl)
    .first<{ id: string; title: string; last_fetched_at: number | null }>();

  if (cachedFeed && cachedFeed.last_fetched_at !== null && now - cachedFeed.last_fetched_at < cooldownMs) {
    const existingSub = await db
      .prepare('SELECT id FROM subscriptions WHERE user_id = ? AND feed_id = ?')
      .bind(user.id, cachedFeed.id)
      .first<{ id: string }>();

    if (!existingSub) {
      const feedViolation = await checkFeedLimit(db, user, 1);
      if (feedViolation) {
        throw new PlanLimitError(feedViolation);
      }
    }

    let subscriptionId: string;
    if (existingSub) {
      subscriptionId = existingSub.id;
      await db
        .prepare('UPDATE subscriptions SET folder_id = COALESCE(?, folder_id), custom_title = COALESCE(?, custom_title) WHERE id = ?')
        .bind(folderId, customTitle ?? null, subscriptionId)
        .run();
    } else {
      subscriptionId = generateId();
      await db
        .prepare(
          `INSERT INTO subscriptions (id, user_id, feed_id, folder_id, custom_title, sort_order, created_at)
           VALUES (?, ?, ?, ?, ?, 0, ?)`
        )
        .bind(subscriptionId, user.id, cachedFeed.id, folderId, customTitle ?? null, now)
        .run();
    }

    return {
      subscriptionId,
      feedId: cachedFeed.id,
      title: customTitle || cachedFeed.title,
      newArticlesCount: 0,
    };
  }

  const { finalUrl, parsed, etag, lastModified } = await resolveAndFetchFeed(safeInputUrl);

  let feed = await db
    .prepare('SELECT id, title FROM feeds WHERE url = ?')
    .bind(finalUrl)
    .first<{ id: string; title: string }>();

  let existingSub: { id: string } | null = null;
  if (feed) {
    existingSub = await db
      .prepare('SELECT id FROM subscriptions WHERE user_id = ? AND feed_id = ?')
      .bind(user.id, feed.id)
      .first<{ id: string }>();
  }

  // Enforce plan feed cap before creating a brand-new subscription
  if (!existingSub) {
    const feedViolation = await checkFeedLimit(db, user, 1);
    if (feedViolation) {
      throw new PlanLimitError(feedViolation);
    }
  }

  let feedId: string;
  if (!feed) {
    feedId = generateId();
    await db
      .prepare(
        `INSERT INTO feeds (id, url, site_url, title, description, icon_url, etag, last_modified, last_fetched_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        feedId,
        finalUrl,
        parsed.siteUrl,
        parsed.title,
        parsed.description,
        parsed.iconUrl,
        etag,
        lastModified,
        now,
        now
      )
      .run();
  } else {
    feedId = feed.id;
  }

  let subscriptionId: string;
  if (existingSub) {
    subscriptionId = existingSub.id;
    await db
      .prepare('UPDATE subscriptions SET folder_id = COALESCE(?, folder_id), custom_title = COALESCE(?, custom_title) WHERE id = ?')
      .bind(folderId, customTitle ?? null, subscriptionId)
      .run();
  } else {
    subscriptionId = generateId();
    await db
      .prepare(
        `INSERT INTO subscriptions (id, user_id, feed_id, folder_id, custom_title, sort_order, created_at)
         VALUES (?, ?, ?, ?, ?, 0, ?)`
      )
      .bind(subscriptionId, user.id, feedId, folderId, customTitle ?? null, now)
      .run();
  }

  const newArticlesCount = await upsertFeedAndArticles(
    db,
    feedId,
    parsed,
    etag,
    lastModified,
    now,
    contentBucket
  );
  return {
    subscriptionId,
    feedId,
    title: customTitle || parsed.title,
    newArticlesCount,
  };
}

feedRoutes.post('/feeds/subscribe', async (c) => {
  const user = c.get('user');
  const rl = await enforceRateLimit({
    scope: 'feeds:subscribe',
    key: user.id,
    maxRequests: 30,
    windowSec: 15 * 60,
    binding: c.env.RATE_LIMIT_API,
    kv: c.env.CACHE_KV,
  });
  if (!rl.allowed) {
    c.header('Retry-After', String(rl.retryAfterSec));
    return c.json({ error: 'Too many feed subscriptions in a short time. Please try again shortly.' }, 429);
  }
  const body = await c.req
    .json<{ url?: string; folderId?: string | null; newFolderName?: string | null; customTitle?: string | null }>()
    .catch(() => ({} as { url?: string; folderId?: string | null; newFolderName?: string | null; customTitle?: string | null }));

  if (!body.url || !body.url.trim()) {
    return c.json({ error: 'Please provide a feed or website URL.' }, 400);
  }

  try {
    let folderId = body.folderId || null;
    if (!folderId && body.newFolderName && body.newFolderName.trim()) {
      folderId = await ensureFolder(c.env.DB, user, body.newFolderName.trim());
    }
    const result = await subscribeUserToFeedUrl(
      c.env.DB,
      user,
      body.url,
      folderId,
      body.customTitle,
      c.env.CONTENT_BUCKET
    );
    const sidebar = await getSidebarSnapshot(c.env.DB, user.id, user.plan, getNewsletterEmailDomain(c.env));
    return c.json({ ...result, sidebar }, 201);
  } catch (err) {
    if (err instanceof PlanLimitError) {
      return planLimitResponse(c, err.violation);
    }
    return c.json({ error: err instanceof Error ? err.message : 'Failed to subscribe to feed.' }, 400);
  }
});

feedRoutes.post('/feeds/starter-pack', async (c) => {
  const user = c.get('user');
  const body = await c.req.json<{ urls?: string[] }>().catch(() => ({} as { urls?: string[] }));
  const chosen = body.urls && body.urls.length > 0
    ? STARTER_FEEDS.filter((f) => body.urls!.includes(f.url))
    : STARTER_FEEDS;

  const results: Array<{ title: string; ok: boolean; error?: string }> = [];
  let planViolation: PlanLimitViolation | null = null;
  for (const item of chosen) {
    try {
      let folderId: string | null = null;
      try {
        folderId = await ensureFolder(c.env.DB, user, item.folder);
      } catch (folderErr) {
        if (folderErr instanceof PlanLimitError) {
          // If folder cap reached, still allow subscribing ungrouped when feed slots remain
          folderId = null;
        } else {
          throw folderErr;
        }
      }
      await subscribeUserToFeedUrl(c.env.DB, user, item.url, folderId, item.title, c.env.CONTENT_BUCKET);
      results.push({ title: item.title, ok: true });
    } catch (err) {
      if (err instanceof PlanLimitError) {
        planViolation = err.violation;
      }
      results.push({
        title: item.title,
        ok: false,
        error: err instanceof Error ? err.message : 'Failed',
      });
    }
  }

  const anySucceeded = results.some((r) => r.ok);
  if (!anySucceeded && planViolation) {
    return planLimitResponse(c, planViolation);
  }

  const sidebar = await getSidebarSnapshot(c.env.DB, user.id, user.plan, getNewsletterEmailDomain(c.env));
  return c.json({ results, sidebar });
});

feedRoutes.post('/feeds/:id/refresh', async (c) => {
  const user = c.get('user');
  const feedId = c.req.param('id');
  const sub = await c.env.DB.prepare('SELECT id FROM subscriptions WHERE user_id = ? AND feed_id = ?')
    .bind(user.id, feedId)
    .first();
  if (!sub) return c.json({ error: 'Subscription not found' }, 404);

  const cooldownMs = getPlanLimits(user.plan).cronPollIntervalMs;
  const result = await refreshFeedById(c.env.DB, feedId, {
    force: false,
    minCooldownMs: cooldownMs,
    contentBucket: c.env.CONTENT_BUCKET,
  });
  const sidebar = await getSidebarSnapshot(c.env.DB, user.id, user.plan, getNewsletterEmailDomain(c.env));
  return c.json({ result, sidebar });
});

feedRoutes.post('/feeds/refresh-all', async (c) => {
  const user = c.get('user');
  const body = await c.req
    .json<{
      folderId?: string | null;
      onlyUnfetched?: boolean;
      batchSize?: number;
      excludeIds?: string[];
    }>()
    .catch(
      () =>
        ({} as {
          folderId?: string | null;
          onlyUnfetched?: boolean;
          batchSize?: number;
          excludeIds?: string[];
        })
    );

  const batchSize = Math.max(1, Math.min(20, Number(body.batchSize) || 15));
  const excludeSet = new Set(body.excludeIds ?? []);
  const freshnessCooldownMs = getPlanLimits(user.plan).cronPollIntervalMs;

  const where: string[] = ['s.user_id = ?', "COALESCE(f.kind, 'rss') = 'rss'"];
  const binds: unknown[] = [user.id];
  if (body.folderId) {
    where.push('s.folder_id = ?');
    binds.push(body.folderId);
  }
  if (body.onlyUnfetched) {
    where.push('f.last_fetched_at IS NULL');
  } else {
    where.push('(f.last_fetched_at IS NULL OR f.last_fetched_at <= ?)');
    binds.push(Date.now() - freshnessCooldownMs);
  }

  const { results: subs } = await c.env.DB.prepare(
    `SELECT s.feed_id
     FROM subscriptions s
     JOIN feeds f ON f.id = s.feed_id
     WHERE ${where.join(' AND ')}
     ORDER BY COALESCE(f.last_fetched_at, 0) ASC`
  )
    .bind(...binds)
    .all<{ feed_id: string }>();

  const candidateIds = (subs ?? []).map((s) => s.feed_id).filter((id) => !excludeSet.has(id));
  const feedIds = candidateIds.slice(0, batchSize);

  const settled = await runWithConcurrency(feedIds, 6, (id) =>
    refreshFeedById(c.env.DB, id, {
      force: false,
      minCooldownMs: freshnessCooldownMs,
      contentBucket: c.env.CONTENT_BUCKET,
    })
  );
  const refreshedResults = settled.filter((r) => !r.skippedFresh);
  const totalNew = settled.reduce((acc, r) => acc + r.newArticlesCount, 0);
  const errors = settled.filter((r) => r.error).map((r) => ({ feedId: r.feedId, title: r.title, error: r.error }));

  const unfetchedRow = await c.env.DB.prepare(
    `SELECT COUNT(*) AS cnt
     FROM subscriptions s
     JOIN feeds f ON f.id = s.feed_id
     WHERE s.user_id = ? AND COALESCE(f.kind, 'rss') = 'rss' AND f.last_fetched_at IS NULL`
  )
    .bind(user.id)
    .first<{ cnt: number }>();

  const sidebar = await getSidebarSnapshot(c.env.DB, user.id, user.plan, getNewsletterEmailDomain(c.env));

  return c.json({
    refreshedCount: refreshedResults.length,
    refreshedFeedIds: feedIds,
    remainingInScope: Math.max(0, candidateIds.length - feedIds.length),
    remainingUnfetched: Number(unfetchedRow?.cnt || 0),
    totalNew,
    errors,
    cooldownMs: freshnessCooldownMs,
    sidebar,
  });
});

feedRoutes.patch('/subscriptions/:id', async (c) => {
  const user = c.get('user');
  const subId = c.req.param('id');
  const body = await c.req
    .json<{
      customTitle?: string | null;
      folderId?: string | null;
      viewMode?: ViewMode | null;
      alwaysExtract?: boolean;
    }>()
    .catch(
      () =>
        ({} as {
          customTitle?: string | null;
          folderId?: string | null;
          viewMode?: ViewMode | null;
          alwaysExtract?: boolean;
        })
    );

  const existing = await c.env.DB.prepare('SELECT id FROM subscriptions WHERE id = ? AND user_id = ?')
    .bind(subId, user.id)
    .first();
  if (!existing) return c.json({ error: 'Subscription not found' }, 404);

  const sets: string[] = [];
  const binds: unknown[] = [];

  if ('customTitle' in body) {
    sets.push('custom_title = ?');
    binds.push(body.customTitle ? body.customTitle.trim() : null);
  }
  if ('folderId' in body) {
    sets.push('folder_id = ?');
    binds.push(body.folderId || null);
  }
  if ('viewMode' in body) {
    sets.push('view_mode = ?');
    binds.push(body.viewMode || null);
  }
  if (typeof body.alwaysExtract === 'boolean') {
    sets.push('always_extract = ?');
    binds.push(body.alwaysExtract ? 1 : 0);
  }

  if (sets.length > 0) {
    binds.push(subId, user.id);
    await c.env.DB.prepare(`UPDATE subscriptions SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`)
      .bind(...binds)
      .run();
  }

  const sidebar = await getSidebarSnapshot(c.env.DB, user.id, user.plan, getNewsletterEmailDomain(c.env));
  return c.json({ sidebar });
});

feedRoutes.post('/subscriptions/reorder', async (c) => {
  const user = c.get('user');
  const body = await c.req
    .json<{ items?: Array<{ id: string; folderId: string | null; sortOrder: number }> }>()
    .catch(() => ({} as { items?: Array<{ id: string; folderId: string | null; sortOrder: number }> }));

  const items = (body.items || []).slice(0, 500);
  if (items.length > 0) {
    const stmts = items.map((item) =>
      c.env.DB.prepare(
        'UPDATE subscriptions SET folder_id = ?, sort_order = ? WHERE id = ? AND user_id = ?'
      ).bind(item.folderId || null, Math.max(0, Math.floor(item.sortOrder)), item.id, user.id)
    );
    for (let i = 0; i < stmts.length; i += 80) {
      await c.env.DB.batch(stmts.slice(i, i + 80));
    }
  }

  const sidebar = await getSidebarSnapshot(c.env.DB, user.id, user.plan, getNewsletterEmailDomain(c.env));
  return c.json({ sidebar });
});

feedRoutes.delete('/subscriptions/:id', async (c) => {
  const user = c.get('user');
  const subId = c.req.param('id');
  const sub = await c.env.DB.prepare('SELECT feed_id FROM subscriptions WHERE id = ? AND user_id = ?')
    .bind(subId, user.id)
    .first<{ feed_id: string }>();
  if (sub) {
    await c.env.DB.batch([
      c.env.DB.prepare('DELETE FROM newsletter_inboxes WHERE feed_id = ? AND user_id = ?').bind(sub.feed_id, user.id),
      c.env.DB.prepare('DELETE FROM subscriptions WHERE id = ? AND user_id = ?').bind(subId, user.id),
    ]);
  }
  const sidebar = await getSidebarSnapshot(c.env.DB, user.id, user.plan, getNewsletterEmailDomain(c.env));
  return c.json({ sidebar });
});

// Folders CRUD
feedRoutes.post('/folders/reorder', async (c) => {
  const user = c.get('user');
  const body = await c.req
    .json<{ folderIds?: string[] }>()
    .catch(() => ({} as { folderIds?: string[] }));

  const folderIds = (body.folderIds || []).slice(0, 200);
  if (folderIds.length > 0) {
    const stmts = folderIds.map((folderId, index) =>
      c.env.DB.prepare('UPDATE folders SET sort_order = ? WHERE id = ? AND user_id = ?').bind(
        index,
        folderId,
        user.id
      )
    );
    for (let i = 0; i < stmts.length; i += 80) {
      await c.env.DB.batch(stmts.slice(i, i + 80));
    }
  }

  const sidebar = await getSidebarSnapshot(c.env.DB, user.id, user.plan, getNewsletterEmailDomain(c.env));
  return c.json({ sidebar });
});

feedRoutes.post('/folders', async (c) => {
  const user = c.get('user');
  const body = await c.req
    .json<{ name?: string; icon?: string | null }>()
    .catch(() => ({} as { name?: string; icon?: string | null }));
  const name = (body.name || '').trim();
  if (!name) return c.json({ error: 'Folder name is required' }, 400);

  try {
    const id = await ensureFolder(c.env.DB, user, name, body.icon);
    const sidebar = await getSidebarSnapshot(c.env.DB, user.id, user.plan, getNewsletterEmailDomain(c.env));
    return c.json({ id, sidebar }, 201);
  } catch (err) {
    if (err instanceof PlanLimitError) {
      return planLimitResponse(c, err.violation);
    }
    return c.json({ error: err instanceof Error ? err.message : 'Failed to create folder' }, 400);
  }
});

feedRoutes.patch('/folders/:id', async (c) => {
  const user = c.get('user');
  const folderId = c.req.param('id');
  const body = await c.req
    .json<{ name?: string; icon?: string | null; collapsed?: boolean; viewMode?: ViewMode | null }>()
    .catch(
      () =>
        ({} as {
          name?: string;
          icon?: string | null;
          collapsed?: boolean;
          viewMode?: ViewMode | null;
        })
    );

  const sets: string[] = [];
  const binds: unknown[] = [];
  if (typeof body.name === 'string' && body.name.trim()) {
    const nextName = body.name.trim();
    const conflict = await c.env.DB.prepare(
      'SELECT id FROM folders WHERE user_id = ? AND name = ? AND id != ?'
    )
      .bind(user.id, nextName, folderId)
      .first<{ id: string }>();
    if (conflict) {
      return c.json({ error: `A folder named "${nextName}" already exists.` }, 409);
    }
    sets.push('name = ?');
    binds.push(nextName);
  }
  if ('icon' in body) {
    sets.push('icon = ?');
    binds.push(sanitizeFolderIcon(body.icon));
  }
  if (typeof body.collapsed === 'boolean') {
    sets.push('collapsed = ?');
    binds.push(body.collapsed ? 1 : 0);
  }
  if ('viewMode' in body) {
    sets.push('view_mode = ?');
    binds.push(body.viewMode || null);
  }

  if (sets.length > 0) {
    binds.push(folderId, user.id);
    await c.env.DB.prepare(`UPDATE folders SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`)
      .bind(...binds)
      .run();
  }

  const sidebar = await getSidebarSnapshot(c.env.DB, user.id, user.plan, getNewsletterEmailDomain(c.env));
  return c.json({ sidebar });
});

feedRoutes.delete('/folders/:id', async (c) => {
  const user = c.get('user');
  const folderId = c.req.param('id');
  await c.env.DB.prepare('UPDATE subscriptions SET folder_id = NULL WHERE folder_id = ? AND user_id = ?')
    .bind(folderId, user.id)
    .run();
  await c.env.DB.prepare('DELETE FROM folders WHERE id = ? AND user_id = ?').bind(folderId, user.id).run();
  const sidebar = await getSidebarSnapshot(c.env.DB, user.id, user.plan, getNewsletterEmailDomain(c.env));
  return c.json({ sidebar });
});

// OPML Import & Export
feedRoutes.get('/opml/export', async (c) => {
  const user = c.get('user');
  const snapshot = await getSidebarSnapshot(c.env.DB, user.id, user.plan, getNewsletterEmailDomain(c.env));
  const xml = generateOpml(
    snapshot.folders.map((f) => ({ id: f.id, name: f.name })),
    snapshot.subscriptions
      .filter((s) => s.kind !== 'newsletter')
      .map((s) => ({
        title: s.title,
        url: s.url,
        siteUrl: s.siteUrl,
        folderId: s.folderId,
      }))
  );
  return new Response(xml, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Content-Disposition': 'attachment; filename="wellspring-subscriptions.opml"',
    },
  });
});

feedRoutes.post('/opml/import', async (c) => {
  const user = c.get('user');
  const body = await c.req.json<{ opmlXml?: string; fetchImmediately?: boolean }>().catch(() => ({} as { opmlXml?: string; fetchImmediately?: boolean }));
  if (!body.opmlXml || !body.opmlXml.trim()) {
    return c.json({ error: 'OPML XML content is required.' }, 400);
  }

  let entries;
  try {
    entries = parseOpml(body.opmlXml);
  } catch {
    return c.json({ error: 'Invalid OPML XML file.' }, 400);
  }

  if (entries.length === 0) {
    return c.json({ error: 'No feed entries found in OPML.' }, 400);
  }

  const limits = getPlanLimits(user.plan);
  const [existingSubsRes, existingFoldersRes] = await Promise.all([
    c.env.DB.prepare(
      `SELECT f.url
       FROM subscriptions s
       JOIN feeds f ON f.id = s.feed_id
       WHERE s.user_id = ?`
    )
      .bind(user.id)
      .all<{ url: string }>(),
    c.env.DB.prepare('SELECT id, name, icon FROM folders WHERE user_id = ?')
      .bind(user.id)
      .all<{ id: string; name: string; icon: string | null }>(),
  ]);

  const subscribedUrls = new Set((existingSubsRes.results ?? []).map((r) => r.url));
  let currentSubCount = subscribedUrls.size;
  const folderCache = new Map<string, { id: string; icon: string | null }>(
    (existingFoldersRes.results ?? []).map((f) => [f.name, { id: f.id, icon: f.icon || null }])
  );
  let currentFolderCount = folderCache.size;

  let imported = 0;
  let skippedByPlanLimit = 0;
  const now = Date.now();
  const createdFeedIds: string[] = [];

  for (const entry of entries.slice(0, limits.maxFeeds)) {
    let safeXmlUrl: string;
    try {
      safeXmlUrl = assertSafeFeedUrl(entry.xmlUrl, false);
    } catch {
      continue;
    }
    const alreadySubscribed = subscribedUrls.has(safeXmlUrl);
    if (!alreadySubscribed && currentSubCount >= limits.maxFeeds) {
      skippedByPlanLimit++;
      continue;
    }

    let folderId: string | null = null;
    if (entry.folder) {
      const folderName = entry.folder.trim();
      const folderIcon = sanitizeFolderIcon(entry.folderIcon);
      const existingFolder = folderCache.get(folderName);
      if (existingFolder) {
        folderId = existingFolder.id;
        if (!existingFolder.icon && folderIcon) {
          await c.env.DB.prepare('UPDATE folders SET icon = ? WHERE id = ? AND user_id = ?')
            .bind(folderIcon, existingFolder.id, user.id)
            .run();
          existingFolder.icon = folderIcon;
        }
      } else if (limits.maxFolders === null || currentFolderCount < limits.maxFolders) {
        const newFolderId = generateId();
        await c.env.DB.prepare(
          'INSERT INTO folders (id, user_id, name, icon, sort_order, collapsed, created_at) VALUES (?, ?, ?, ?, 0, 0, ?)'
        )
          .bind(newFolderId, user.id, folderName, folderIcon, now)
          .run();
        folderCache.set(folderName, { id: newFolderId, icon: folderIcon });
        currentFolderCount++;
        folderId = newFolderId;
      }
    }

    let feed = await c.env.DB.prepare('SELECT id FROM feeds WHERE url = ?')
      .bind(safeXmlUrl)
      .first<{ id: string }>();

    let feedId: string;
    if (!feed) {
      feedId = generateId();
      let iconUrl: string | null = null;
      try {
        const host = new URL(entry.htmlUrl || safeXmlUrl).hostname;
        iconUrl = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`;
      } catch {
        iconUrl = null;
      }
      await c.env.DB.prepare(
        `INSERT OR IGNORE INTO feeds (id, url, site_url, title, icon_url, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
        .bind(feedId, safeXmlUrl, entry.htmlUrl, entry.title, iconUrl, now)
        .run();
      createdFeedIds.push(feedId);
    } else {
      feedId = feed.id;
    }

    await c.env.DB.prepare(
      `INSERT OR IGNORE INTO subscriptions (id, user_id, feed_id, folder_id, custom_title, sort_order, created_at)
       VALUES (?, ?, ?, ?, ?, 0, ?)`
    )
      .bind(generateId(), user.id, feedId, folderId, entry.title, now)
      .run();

    if (!alreadySubscribed) {
      subscribedUrls.add(safeXmlUrl);
      currentSubCount++;
    }
    imported++;
  }

  if (entries.length > limits.maxFeeds) {
    skippedByPlanLimit += entries.length - limits.maxFeeds;
  }

  if (imported === 0 && skippedByPlanLimit > 0) {
    const violation = await checkFeedLimit(c.env.DB, user, 1);
    if (violation) return planLimitResponse(c, violation);
  }

  // Optionally fetch the first batch immediately; client will seamlessly drain remaining unfetched feeds
  const fetchLimit = body.fetchImmediately === false ? 0 : Math.min(10, createdFeedIds.length);
  if (fetchLimit > 0) {
    await runWithConcurrency(createdFeedIds.slice(0, fetchLimit), 6, (id) =>
      refreshFeedById(c.env.DB, id, { force: false, contentBucket: c.env.CONTENT_BUCKET })
    );
  }

  const unfetchedRow = await c.env.DB.prepare(
    `SELECT COUNT(*) AS cnt
     FROM subscriptions s
     JOIN feeds f ON f.id = s.feed_id
     WHERE s.user_id = ? AND COALESCE(f.kind, 'rss') = 'rss' AND f.last_fetched_at IS NULL`
  )
    .bind(user.id)
    .first<{ cnt: number }>();

  const sidebar = await getSidebarSnapshot(c.env.DB, user.id, user.plan, getNewsletterEmailDomain(c.env));
  return c.json({
    imported,
    skippedByPlanLimit,
    fetchedNow: fetchLimit,
    remainingUnfetched: Number(unfetchedRow?.cnt || 0),
    sidebar,
  });
});
