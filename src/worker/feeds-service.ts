import { generateId } from './auth';
import { putArticleBody } from './content-store';
import { discoverFeedUrlsFromHtml, parseFeedContent, type ParsedFeed } from './rss';
import { applyRulesForFeedSubscribers } from './rules';
import { PLAN_LIMITS, getUtcDateKey } from '../shared/types';
import { TELEMETRY_RAW_RETENTION_DAYS } from '../shared/telemetry';

export const DORMANT_USER_THRESHOLD_MS = 7 * 24 * 60 * 60 * 1000; // 7 days without activity
export const DORMANT_FEED_INTERVAL_MS = 24 * 60 * 60 * 1000; // 24h for feeds with only dormant subscribers
export const ACTIVE_FEED_RECENCY_MS = 48 * 60 * 60 * 1000; // Published within 48h -> fast overnight cap
export const MEDIUM_FEED_RECENCY_MS = 14 * 24 * 60 * 60 * 1000; // Published within 14d -> medium cap
export const ACTIVE_FEED_MAX_BACKOFF_MS = 2 * 60 * 60 * 1000; // 2h max backoff for active news sites
export const MEDIUM_FEED_MAX_BACKOFF_MS = 12 * 60 * 60 * 1000; // 12h max backoff for weekly/irregular blogs
export const QUIET_FEED_MAX_BACKOFF_MS = 24 * 60 * 60 * 1000; // 24h max backoff for low-frequency blogs
export const ERROR_BASE_BACKOFF_MS = 60 * 60 * 1000; // 1h initial backoff on error
export const ERROR_MAX_BACKOFF_MS = 24 * 60 * 60 * 1000; // 24h max backoff on repeated errors

export interface AdaptivePollInput {
  baseIntervalMs: number;
  hasActiveSubscriber: boolean;
  outcome: 'new_articles' | 'unchanged' | 'error';
  consecutiveUnchanged: number;
  consecutiveErrors: number;
  lastArticleAt: number | null;
  now: number;
}

export interface AdaptivePollPlan {
  consecutiveUnchanged: number;
  consecutiveErrors: number;
  intervalMs: number;
  nextFetchAt: number;
}

export function baseIntervalForTierRank(tierRank: number | null | undefined): number {
  if (tierRank === 3) return PLAN_LIMITS.pro.cronPollIntervalMs;
  if (tierRank === 2) return PLAN_LIMITS.plus.cronPollIntervalMs;
  return PLAN_LIMITS.free.cronPollIntervalMs;
}

/**
 * Computes the next scheduled poll interval using velocity-aware exponential backoff:
 * - New articles snap immediately back to the subscriber tier's base interval.
 * - Unchanged fetches double the wait interval up to a cap chosen by how recently
 *   the feed actually published (2h active / 12h medium / 24h quiet).
 * - Errors back off exponentially (1h -> 2h -> 4h -> ... -> 24h).
 * - Feeds with zero subscribers active in the last 7 days drop to 24h polling.
 */
export function computeNextFeedPoll(input: AdaptivePollInput): AdaptivePollPlan {
  const baseIntervalMs = Math.max(60_000, input.baseIntervalMs);
  const prevUnchanged = Math.max(0, Math.floor(input.consecutiveUnchanged || 0));
  const prevErrors = Math.max(0, Math.floor(input.consecutiveErrors || 0));

  if (input.outcome === 'error') {
    const nextErrors = prevErrors + 1;
    const rawErrorMs = ERROR_BASE_BACKOFF_MS * 2 ** Math.min(nextErrors - 1, 8);
    let intervalMs = Math.min(ERROR_MAX_BACKOFF_MS, rawErrorMs);
    if (!input.hasActiveSubscriber) {
      intervalMs = Math.max(intervalMs, DORMANT_FEED_INTERVAL_MS);
    }
    return {
      consecutiveUnchanged: prevUnchanged,
      consecutiveErrors: nextErrors,
      intervalMs,
      nextFetchAt: input.now + intervalMs,
    };
  }

  if (input.outcome === 'new_articles') {
    const intervalMs = input.hasActiveSubscriber ? baseIntervalMs : DORMANT_FEED_INTERVAL_MS;
    return {
      consecutiveUnchanged: 0,
      consecutiveErrors: 0,
      intervalMs,
      nextFetchAt: input.now + intervalMs,
    };
  }

  // outcome === 'unchanged'
  const nextUnchanged = prevUnchanged + 1;
  const silenceMs =
    input.lastArticleAt !== null && Number.isFinite(input.lastArticleAt)
      ? Math.max(0, input.now - input.lastArticleAt)
      : Number.POSITIVE_INFINITY;

  const maxBackoffMs =
    silenceMs <= ACTIVE_FEED_RECENCY_MS
      ? ACTIVE_FEED_MAX_BACKOFF_MS
      : silenceMs <= MEDIUM_FEED_RECENCY_MS
      ? MEDIUM_FEED_MAX_BACKOFF_MS
      : QUIET_FEED_MAX_BACKOFF_MS;

  const rawIntervalMs = baseIntervalMs * 2 ** Math.min(nextUnchanged, 10);
  const activeIntervalMs = Math.min(maxBackoffMs, Math.max(baseIntervalMs, rawIntervalMs));
  const intervalMs = input.hasActiveSubscriber ? activeIntervalMs : DORMANT_FEED_INTERVAL_MS;

  return {
    consecutiveUnchanged: nextUnchanged,
    consecutiveErrors: 0,
    intervalMs,
    nextFetchAt: input.now + intervalMs,
  };
}

export interface FetchFeedResult {
  feedId: string;
  title: string;
  url: string;
  newArticlesCount: number;
  notModified?: boolean;
  skippedFresh?: boolean;
  lastFetchedAt?: number;
  nextRefreshAt?: number;
  error?: string;
}

export interface RefreshFeedOptions {
  /** Bypass freshness cooldown and conditional ETag / Last-Modified headers (admin only). */
  force?: boolean;
  /** Minimum interval between upstream fetches for this feed. When fresh, skips network fetch. */
  minCooldownMs?: number;
  /** Optional clock override for deterministic tests. */
  now?: number;
  /** R2 bucket for storing gzipped article HTML bodies. */
  contentBucket?: R2Bucket;
}

export const MAX_FEED_BODY_BYTES = 5 * 1024 * 1024; // 5 MiB max feed/HTML download size
export const MAX_DISCOVERY_CANDIDATES = 5; // Cap auto-discovery fan-out per subscribe call
export const FEED_FETCH_TIMEOUT_MS = 12_000;

const FETCH_HEADERS = {
  'User-Agent': 'Wellspring/1.0 (+https://wellspring.app; feed-fetcher)',
  Accept: 'application/rss+xml, application/atom+xml, application/feed+json, application/xml, text/xml, text/html;q=0.8, */*;q=0.5',
};

function isPrivateIpv4(host: string): boolean {
  const parts = host.split('.');
  if (parts.length !== 4) return false;
  const nums = parts.map((p) => (/^\d+$/.test(p) ? Number(p) : Number.NaN));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = nums;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 169 && b === 254) return true; // Link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 168) return true; // RFC1918
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function isPrivateIpv6(rawHost: string): boolean {
  const host = rawHost.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host.includes(':')) return false;
  if (host === '::1' || host === '::' || host === '0:0:0:0:0:0:0:1' || host === '0:0:0:0:0:0:0:0') {
    return true;
  }
  // IPv4-mapped IPv6 (e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1)
  if (host.startsWith('::ffff:')) {
    const rest = host.slice('::ffff:'.length);
    if (isPrivateIpv4(rest)) return true;
    const hexParts = rest.split(':');
    if (hexParts.length === 2 && /^[0-9a-f]{1,4}$/.test(hexParts[0]) && /^[0-9a-f]{1,4}$/.test(hexParts[1])) {
      const hi = parseInt(hexParts[0], 16);
      const lo = parseInt(hexParts[1], 16);
      const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      if (isPrivateIpv4(ipv4)) return true;
    }
  }
  // ULA fc00::/7 (fc.. / fd..) and link-local fe80::/10 (fe8.. / fe9.. / fea.. / feb..)
  if (/^f[cd][0-9a-f]{0,2}:/.test(host)) return true;
  if (/^fe[89ab][0-9a-f]:/.test(host)) return true;
  return false;
}

/**
 * Validates that a feed URL uses http(s) and does not target loopback, link-local,
 * cloud metadata, or private internal network hosts (SSRF protection).
 */
export function assertSafeFeedUrl(rawUrl: string, allowImplicitHttps = false): string {
  let candidate = rawUrl.trim();
  if (!candidate) {
    throw new Error('Invalid feed URL');
  }
  if (allowImplicitHttps && !/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(candidate) && !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error('Invalid feed URL');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https feed URLs are allowed');
  }

  const host = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata' ||
    isPrivateIpv4(host) ||
    isPrivateIpv6(host)
  ) {
    throw new Error('Private or internal feed URLs are not allowed');
  }

  return parsed.toString();
}

/**
 * Reads a Response body as UTF-8 text while enforcing a strict byte cap
 * (prevents Worker OOM / CPU DoS from malicious multi-hundred-MB feed payloads).
 */
export async function readTextWithLimit(res: Response, maxBytes = MAX_FEED_BODY_BYTES): Promise<string> {
  const contentLength = res.headers.get('content-length');
  if (contentLength) {
    const declared = Number(contentLength);
    if (Number.isFinite(declared) && declared > maxBytes) {
      try {
        await res.body?.cancel();
      } catch {
        // Ignore cancel errors
      }
      throw new Error(`Feed response exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB)`);
    }
  }

  if (!res.body) {
    const text = await res.text();
    const bytes = new TextEncoder().encode(text).byteLength;
    if (bytes > maxBytes) {
      throw new Error(`Feed response exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB)`);
    }
    return text;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel();
          throw new Error(`Feed response exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB)`);
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(combined);
}

export async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let nextIdx = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (nextIdx < items.length) {
      const idx = nextIdx++;
      results[idx] = await fn(items[idx]);
    }
  });
  await Promise.all(workers);
  return results;
}

export async function resolveAndFetchFeed(inputUrl: string): Promise<{ finalUrl: string; parsed: ParsedFeed; etag: string | null; lastModified: string | null }> {
  const normalized = assertSafeFeedUrl(inputUrl, true);

  const res = await fetch(normalized, {
    headers: FETCH_HEADERS,
    redirect: 'follow',
    signal: AbortSignal.timeout(FEED_FETCH_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`Could not fetch URL (HTTP ${res.status})`);
  }

  const finalUrl = assertSafeFeedUrl(res.url || normalized, false);
  const text = await readTextWithLimit(res, MAX_FEED_BODY_BYTES);
  const contentType = (res.headers.get('content-type') || '').toLowerCase();

  // Try parsing directly as RSS/Atom/JSON Feed first
  try {
    const parsed = parseFeedContent(text, finalUrl);
    return {
      finalUrl,
      parsed,
      etag: res.headers.get('etag'),
      lastModified: res.headers.get('last-modified'),
    };
  } catch (directErr) {
    // If HTML, attempt bounded feed auto-discovery
    if (contentType.includes('html') || /<html\b|<!doctype\s+html/i.test(text.slice(0, 500))) {
      const discovered = discoverFeedUrlsFromHtml(text, finalUrl).slice(0, MAX_DISCOVERY_CANDIDATES);
      for (const candidateUrl of discovered) {
        try {
          const safeCandidate = assertSafeFeedUrl(candidateUrl, false);
          const feedRes = await fetch(safeCandidate, {
            headers: FETCH_HEADERS,
            redirect: 'follow',
            signal: AbortSignal.timeout(FEED_FETCH_TIMEOUT_MS),
          });
          if (!feedRes.ok) continue;
          const resolvedCandidate = assertSafeFeedUrl(feedRes.url || safeCandidate, false);
          const feedBody = await readTextWithLimit(feedRes, MAX_FEED_BODY_BYTES);
          const parsed = parseFeedContent(feedBody, resolvedCandidate);
          return {
            finalUrl: resolvedCandidate,
            parsed,
            etag: feedRes.headers.get('etag'),
            lastModified: feedRes.headers.get('last-modified'),
          };
        } catch {
          // Try next discovered feed
        }
      }
      throw new Error('No RSS or Atom feed found at that website');
    }
    throw directErr;
  }
}

export async function upsertFeedAndArticles(
  db: D1Database,
  feedId: string,
  parsed: ParsedFeed,
  etag: string | null,
  lastModified: string | null,
  now = Date.now(),
  contentBucket?: R2Bucket
): Promise<number> {
  let newestArticleAt: number | null = null;
  for (const item of parsed.articles) {
    if (Number.isFinite(item.publishedAt)) {
      const clamped = Math.min(item.publishedAt, now);
      if (newestArticleAt === null || clamped > newestArticleAt) {
        newestArticleAt = clamped;
      }
    }
  }

  await db
    .prepare(
      `UPDATE feeds
       SET title = ?, description = ?, site_url = COALESCE(?, site_url),
           icon_url = COALESCE(?, icon_url), etag = ?, last_modified = ?,
           last_fetched_at = ?, last_error = NULL, consecutive_errors = 0,
           last_article_at = CASE
             WHEN ? IS NULL THEN last_article_at
             WHEN last_article_at IS NULL OR ? > last_article_at THEN ?
             ELSE last_article_at
           END
       WHERE id = ?`
    )
    .bind(
      parsed.title,
      parsed.description,
      parsed.siteUrl,
      parsed.iconUrl,
      etag,
      lastModified,
      now,
      newestArticleAt,
      newestArticleAt,
      newestArticleAt,
      feedId
    )
    .run();

  if (parsed.articles.length === 0) return 0;

  // Check existing guids to identify truly new articles (for rule evaluation)
  const { results: existingRows } = await db
    .prepare('SELECT guid FROM articles WHERE feed_id = ? ORDER BY published_at DESC LIMIT 300')
    .bind(feedId)
    .all<{ guid: string }>();
  const existingGuids = new Set((existingRows ?? []).map((r) => r.guid));

  const newArticles: Array<{
    id: string;
    feedId: string;
    title: string;
    contentHtml: string;
    summary: string;
    author: string | null;
    url: string;
  }> = [];

  const candidates: Array<{
    articleId: string;
    item: (typeof parsed.articles)[number];
  }> = [];
  for (const item of parsed.articles) {
    if (existingGuids.has(item.guid)) continue;
    candidates.push({ articleId: generateId(), item });
  }

  // Write gzipped HTML bodies to R2 in bounded parallel batches before inserting metadata into D1
  const bodyMetas = await runWithConcurrency(candidates, 8, async ({ articleId, item }) => {
    const meta = await putArticleBody(contentBucket, articleId, {
      contentHtml: item.contentHtml,
      fullContentHtml: null,
    });
    return { articleId, meta };
  });
  const metaByArticleId = new Map(bodyMetas.map((m) => [m.articleId, m.meta]));

  const stmts: D1PreparedStatement[] = [];
  for (const { articleId, item } of candidates) {
    const meta = metaByArticleId.get(articleId) ?? {
      bytes: 0,
      hasContent: false,
      hasFullContent: false,
    };
    newArticles.push({
      id: articleId,
      feedId,
      title: item.title,
      contentHtml: item.contentHtml,
      summary: item.summary,
      author: item.author,
      url: item.url,
    });
    stmts.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO articles
           (id, feed_id, guid, url, title, author, summary, thumbnail_url, has_content, has_full_content, content_bytes, published_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          articleId,
          feedId,
          item.guid,
          item.url,
          item.title,
          item.author,
          item.summary,
          item.thumbnailUrl,
          meta.hasContent ? 1 : 0,
          meta.hasFullContent ? 1 : 0,
          meta.bytes,
          item.publishedAt,
          now
        )
    );
  }

  for (let i = 0; i < stmts.length; i += 50) {
    await db.batch(stmts.slice(i, i + 50));
  }

  // Run rules across all subscribers of this feed in a single batched pass
  if (newArticles.length > 0) {
    await applyRulesForFeedSubscribers(db, feedId, newArticles);
  }

  return newArticles.length;
}

export async function refreshFeedById(
  db: D1Database,
  feedId: string,
  forceOrOptions: boolean | RefreshFeedOptions = false
): Promise<FetchFeedResult> {
  const opts: RefreshFeedOptions =
    typeof forceOrOptions === 'boolean' ? { force: forceOrOptions } : forceOrOptions;
  const force = Boolean(opts.force);
  const minCooldownMs = Math.max(0, Number(opts.minCooldownMs || 0));
  const now = opts.now ?? Date.now();

  const feed = await db
    .prepare(
      `SELECT
         f.id, f.kind, f.url, f.title, f.etag, f.last_modified, f.last_fetched_at,
         f.consecutive_unchanged, f.consecutive_errors, f.last_article_at,
         MAX(CASE u.plan WHEN 'pro' THEN 3 WHEN 'plus' THEN 2 ELSE 1 END) AS max_tier_rank,
         MAX(COALESCE(u.last_active_at, u.created_at)) AS max_subscriber_active_at
       FROM feeds f
       LEFT JOIN subscriptions s ON s.feed_id = f.id
       LEFT JOIN users u ON u.id = s.user_id
       WHERE f.id = ?
       GROUP BY f.id`
    )
    .bind(feedId)
    .first<{
      id: string;
      kind?: string | null;
      url: string;
      title: string;
      etag: string | null;
      last_modified: string | null;
      last_fetched_at: number | null;
      consecutive_unchanged?: number | null;
      consecutive_errors?: number | null;
      last_article_at?: number | null;
      max_tier_rank?: number | null;
      max_subscriber_active_at?: number | null;
    }>();

  if (!feed) {
    throw new Error('Feed not found');
  }

  // Newsletter feeds receive push deliveries via inbound email and are never HTTP-polled
  if (feed.kind === 'newsletter' || feed.url.startsWith('newsletter://')) {
    return {
      feedId: feed.id,
      title: feed.title,
      url: feed.url,
      newArticlesCount: 0,
      skippedFresh: true,
      lastFetchedAt: feed.last_fetched_at ?? now,
    };
  }

  const baseIntervalMs = baseIntervalForTierRank(feed.max_tier_rank);
  const hasActiveSubscriber =
    feed.max_subscriber_active_at == null
      ? true
      : now - feed.max_subscriber_active_at < DORMANT_USER_THRESHOLD_MS;
  const prevUnchanged = Number(feed.consecutive_unchanged || 0);
  const prevErrors = Number(feed.consecutive_errors || 0);
  const prevLastArticleAt = feed.last_article_at ?? null;

  // Fast read-only guard: skip upstream fetch (and D1 writes) when feed is still fresh
  if (!force && minCooldownMs > 0 && feed.last_fetched_at !== null && now - feed.last_fetched_at < minCooldownMs) {
    return {
      feedId: feed.id,
      title: feed.title,
      url: feed.url,
      newArticlesCount: 0,
      skippedFresh: true,
      lastFetchedAt: feed.last_fetched_at,
      nextRefreshAt: feed.last_fetched_at + minCooldownMs,
    };
  }

  // Optimistic stampede claim: if multiple subscribers refresh the same stale feed concurrently,
  // only the winning Worker hits the upstream publisher.
  if (!force && minCooldownMs > 0) {
    const staleBefore = now - minCooldownMs;
    const claim = await db
      .prepare(
        `UPDATE feeds
         SET last_fetched_at = ?
         WHERE id = ? AND (last_fetched_at IS NULL OR last_fetched_at <= ?)`
      )
      .bind(now, feed.id, staleBefore)
      .run();
    if ((claim.meta?.changes ?? 0) === 0) {
      return {
        feedId: feed.id,
        title: feed.title,
        url: feed.url,
        newArticlesCount: 0,
        skippedFresh: true,
        lastFetchedAt: now,
        nextRefreshAt: now + minCooldownMs,
      };
    }
  }

  const headers: Record<string, string> = { ...FETCH_HEADERS };
  if (!force && feed.etag) headers['If-None-Match'] = feed.etag;
  if (!force && feed.last_modified) headers['If-Modified-Since'] = feed.last_modified;

  try {
    const safeUrl = assertSafeFeedUrl(feed.url, false);
    const res = await fetch(safeUrl, {
      headers,
      redirect: 'follow',
      signal: AbortSignal.timeout(FEED_FETCH_TIMEOUT_MS),
    });
    if (res.status === 304) {
      const fetchedAt = opts.now ?? Date.now();
      const plan = computeNextFeedPoll({
        baseIntervalMs,
        hasActiveSubscriber,
        outcome: 'unchanged',
        consecutiveUnchanged: prevUnchanged,
        consecutiveErrors: prevErrors,
        lastArticleAt: prevLastArticleAt,
        now: fetchedAt,
      });
      await db
        .prepare(
          `UPDATE feeds
           SET last_fetched_at = ?, last_error = NULL,
               consecutive_unchanged = ?, consecutive_errors = 0, next_fetch_at = ?
           WHERE id = ?`
        )
        .bind(fetchedAt, plan.consecutiveUnchanged, plan.nextFetchAt, feed.id)
        .run();
      return {
        feedId: feed.id,
        title: feed.title,
        url: feed.url,
        newArticlesCount: 0,
        notModified: true,
        lastFetchedAt: fetchedAt,
        nextRefreshAt: plan.nextFetchAt,
      };
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const finalUrl = assertSafeFeedUrl(res.url || safeUrl, false);
    const body = await readTextWithLimit(res, MAX_FEED_BODY_BYTES);
    const parsed = parseFeedContent(body, finalUrl);
    const fetchedAt = opts.now ?? Date.now();
    const newCount = await upsertFeedAndArticles(
      db,
      feed.id,
      parsed,
      res.headers.get('etag'),
      res.headers.get('last-modified'),
      fetchedAt,
      opts.contentBucket
    );

    let effectiveLastArticleAt = prevLastArticleAt;
    for (const item of parsed.articles) {
      if (Number.isFinite(item.publishedAt)) {
        const clamped = Math.min(item.publishedAt, fetchedAt);
        if (effectiveLastArticleAt === null || clamped > effectiveLastArticleAt) {
          effectiveLastArticleAt = clamped;
        }
      }
    }
    if (newCount > 0 && (effectiveLastArticleAt === null || effectiveLastArticleAt < fetchedAt - ACTIVE_FEED_RECENCY_MS)) {
      effectiveLastArticleAt = fetchedAt;
    }

    const plan = computeNextFeedPoll({
      baseIntervalMs,
      hasActiveSubscriber,
      outcome: newCount > 0 ? 'new_articles' : 'unchanged',
      consecutiveUnchanged: prevUnchanged,
      consecutiveErrors: prevErrors,
      lastArticleAt: effectiveLastArticleAt,
      now: fetchedAt,
    });

    await db
      .prepare(
        `UPDATE feeds
         SET consecutive_unchanged = ?, consecutive_errors = 0, next_fetch_at = ?
         WHERE id = ?`
      )
      .bind(plan.consecutiveUnchanged, plan.nextFetchAt, feed.id)
      .run();

    return {
      feedId: feed.id,
      title: parsed.title,
      url: feed.url,
      newArticlesCount: newCount,
      lastFetchedAt: fetchedAt,
      nextRefreshAt: plan.nextFetchAt,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown feed fetch error';
    const fetchedAt = opts.now ?? Date.now();
    const plan = computeNextFeedPoll({
      baseIntervalMs,
      hasActiveSubscriber,
      outcome: 'error',
      consecutiveUnchanged: prevUnchanged,
      consecutiveErrors: prevErrors,
      lastArticleAt: prevLastArticleAt,
      now: fetchedAt,
    });
    await db
      .prepare(
        `UPDATE feeds
         SET last_fetched_at = ?, last_error = ?, consecutive_errors = ?, next_fetch_at = ?
         WHERE id = ?`
      )
      .bind(fetchedAt, msg, plan.consecutiveErrors, plan.nextFetchAt, feed.id)
      .run();
    return {
      feedId: feed.id,
      title: feed.title,
      url: feed.url,
      newArticlesCount: 0,
      lastFetchedAt: fetchedAt,
      nextRefreshAt: plan.nextFetchAt,
      error: msg,
    };
  }
}

/**
 * When a user returns from dormancy (>7 days inactive), wake up their healthy feeds
 * so Cron prioritizes them on the next tick without disrupting backoff for active daily logins.
 */
export async function wakeUserFeeds(
  db: D1Database,
  userId: string,
  baseIntervalMs: number,
  now = Date.now()
): Promise<void> {
  await db
    .prepare(
      `UPDATE feeds
       SET next_fetch_at = CASE
         WHEN last_fetched_at IS NULL THEN ?
         WHEN last_fetched_at + ? <= ? THEN ?
         ELSE last_fetched_at + ?
       END
       WHERE id IN (SELECT feed_id FROM subscriptions WHERE user_id = ?)
         AND COALESCE(kind, 'rss') = 'rss'
         AND consecutive_errors = 0
         AND (next_fetch_at IS NULL OR next_fetch_at > ?)`
    )
    .bind(now, baseIntervalMs, now, now, baseIntervalMs, userId, now + baseIntervalMs)
    .run();
}

export async function refreshStaleFeedsForCron(
  db: D1Database,
  batchSize = 25,
  contentBucket?: R2Bucket
): Promise<void> {
  const now = Date.now();
  const activeUserCutoff = now - DORMANT_USER_THRESHOLD_MS;
  const proStaleBefore = now - PLAN_LIMITS.pro.cronPollIntervalMs;
  const plusStaleBefore = now - PLAN_LIMITS.plus.cronPollIntervalMs;
  const freeStaleBefore = now - PLAN_LIMITS.free.cronPollIntervalMs;
  const errorStaleBefore = now - ERROR_BASE_BACKOFF_MS;

  const { results: feeds } = await db
    .prepare(
      `SELECT f.id
       FROM (
         SELECT
           f.id,
           f.last_fetched_at,
           f.next_fetch_at,
           f.last_error,
           MAX(CASE u.plan WHEN 'pro' THEN 3 WHEN 'plus' THEN 2 ELSE 1 END) AS tier_rank,
           MAX(CASE WHEN COALESCE(u.last_active_at, u.created_at) >= ? THEN 1 ELSE 0 END) AS has_active_sub
         FROM feeds f
         JOIN subscriptions s ON s.feed_id = f.id
         JOIN users u ON u.id = s.user_id
         WHERE COALESCE(f.kind, 'rss') = 'rss'
         GROUP BY f.id
       ) f
       WHERE f.last_fetched_at IS NULL
          OR (f.next_fetch_at IS NOT NULL AND f.next_fetch_at <= ?)
          OR (
            f.next_fetch_at IS NULL AND (
              (f.last_error IS NOT NULL AND f.last_fetched_at < ?)
              OR (f.last_error IS NULL AND f.tier_rank = 3 AND f.last_fetched_at < ?)
              OR (f.last_error IS NULL AND f.tier_rank = 2 AND f.last_fetched_at < ?)
              OR (f.last_error IS NULL AND f.tier_rank = 1 AND f.last_fetched_at < ?)
            )
          )
       ORDER BY f.has_active_sub DESC, f.tier_rank DESC, COALESCE(f.next_fetch_at, f.last_fetched_at, 0) ASC
       LIMIT ?`
    )
    .bind(activeUserCutoff, now, errorStaleBefore, proStaleBefore, plusStaleBefore, freeStaleBefore, batchSize)
    .all<{ id: string }>();

  if (feeds && feeds.length > 0) {
    await runWithConcurrency(feeds, 6, (f) =>
      refreshFeedById(db, f.id, { force: false, contentBucket })
    );
  }
}

export async function runCronMaintenance(db: D1Database): Promise<void> {
  const now = Date.now();
  const usageRetentionDate = getUtcDateKey(now - 7 * 24 * 60 * 60 * 1000);
  await db.batch([
    // Prune expired auth sessions
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now),
    // Prune expired or already-used password reset tokens
    db.prepare('DELETE FROM password_reset_tokens WHERE expires_at < ? OR used_at IS NOT NULL').bind(now),
    // Prune stale daily extraction usage counters older than 7 days
    db.prepare('DELETE FROM user_daily_usage WHERE usage_date < ?').bind(usageRetentionDate),
  ]);
}

/**
 * Prunes the raw per-event telemetry log past TELEMETRY_RAW_RETENTION_DAYS.
 *
 * Anonymous rollups (article_engagement_daily, feed_engagement_daily,
 * article_reader_engagement) are retained — they carry no account identifier and
 * are what Popular Articles and Suggested Sites actually read. Keeping the raw
 * event stream short-lived bounds both the privacy exposure and the D1 per-database
 * storage cap. Returns the number of rows deleted.
 */
export async function pruneRawTelemetry(
  analyticsDb: D1Database | undefined,
  now = Date.now()
): Promise<number> {
  if (!analyticsDb) return 0;
  const cutoff = now - TELEMETRY_RAW_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  try {
    const res = await analyticsDb
      .prepare('DELETE FROM telemetry_events WHERE created_at < ?')
      .bind(cutoff)
      .run();
    return res.meta?.changes ?? 0;
  } catch {
    return 0;
  }
}
