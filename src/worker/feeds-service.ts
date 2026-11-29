import { generateId } from './auth';
import { discoverFeedUrlsFromHtml, parseFeedContent, type ParsedFeed } from './rss';
import { applyRulesForFeedSubscribers } from './rules';
import { PLAN_LIMITS, getUtcDateKey } from '../shared/types';

export interface FetchFeedResult {
  feedId: string;
  title: string;
  url: string;
  newArticlesCount: number;
  notModified?: boolean;
  error?: string;
}

const FETCH_HEADERS = {
  'User-Agent': 'Wellspring/1.0 (+https://wellspring.app; feed-fetcher)',
  Accept: 'application/rss+xml, application/atom+xml, application/feed+json, application/xml, text/xml, text/html;q=0.8, */*;q=0.5',
};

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
  let normalized = inputUrl.trim();
  if (!/^https?:\/\//i.test(normalized)) {
    normalized = `https://${normalized}`;
  }

  const res = await fetch(normalized, {
    headers: FETCH_HEADERS,
    redirect: 'follow',
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) {
    throw new Error(`Could not fetch URL (HTTP ${res.status})`);
  }

  const finalUrl = res.url || normalized;
  const text = await res.text();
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
    // If HTML, attempt feed auto-discovery
    if (contentType.includes('html') || /<html\b|<!doctype\s+html/i.test(text.slice(0, 500))) {
      const discovered = discoverFeedUrlsFromHtml(text, finalUrl);
      for (const candidateUrl of discovered) {
        try {
          const feedRes = await fetch(candidateUrl, { headers: FETCH_HEADERS, redirect: 'follow' });
          if (!feedRes.ok) continue;
          const feedBody = await feedRes.text();
          const parsed = parseFeedContent(feedBody, feedRes.url || candidateUrl);
          return {
            finalUrl: feedRes.url || candidateUrl,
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
  lastModified: string | null
): Promise<number> {
  const now = Date.now();

  await db
    .prepare(
      `UPDATE feeds
       SET title = ?, description = ?, site_url = COALESCE(?, site_url),
           icon_url = COALESCE(?, icon_url), etag = ?, last_modified = ?,
           last_fetched_at = ?, last_error = NULL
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

  const stmts: D1PreparedStatement[] = [];
  for (const item of parsed.articles) {
    if (existingGuids.has(item.guid)) continue;
    const articleId = generateId();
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
           (id, feed_id, guid, url, title, author, summary, content_html, thumbnail_url, published_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          articleId,
          feedId,
          item.guid,
          item.url,
          item.title,
          item.author,
          item.summary,
          item.contentHtml,
          item.thumbnailUrl,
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

export async function refreshFeedById(db: D1Database, feedId: string, force = false): Promise<FetchFeedResult> {
  const feed = await db
    .prepare('SELECT id, url, title, etag, last_modified FROM feeds WHERE id = ?')
    .bind(feedId)
    .first<{ id: string; url: string; title: string; etag: string | null; last_modified: string | null }>();

  if (!feed) {
    throw new Error('Feed not found');
  }

  const headers: Record<string, string> = { ...FETCH_HEADERS };
  if (!force && feed.etag) headers['If-None-Match'] = feed.etag;
  if (!force && feed.last_modified) headers['If-Modified-Since'] = feed.last_modified;

  try {
    const res = await fetch(feed.url, {
      headers,
      redirect: 'follow',
      signal: AbortSignal.timeout(12_000),
    });
    if (res.status === 304) {
      await db
        .prepare('UPDATE feeds SET last_fetched_at = ?, last_error = NULL WHERE id = ?')
        .bind(Date.now(), feed.id)
        .run();
      return { feedId: feed.id, title: feed.title, url: feed.url, newArticlesCount: 0, notModified: true };
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const body = await res.text();
    const parsed = parseFeedContent(body, res.url || feed.url);
    const newCount = await upsertFeedAndArticles(
      db,
      feed.id,
      parsed,
      res.headers.get('etag'),
      res.headers.get('last-modified')
    );
    return { feedId: feed.id, title: parsed.title, url: feed.url, newArticlesCount: newCount };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown feed fetch error';
    await db
      .prepare('UPDATE feeds SET last_fetched_at = ?, last_error = ? WHERE id = ?')
      .bind(Date.now(), msg, feed.id)
      .run();
    return { feedId: feed.id, title: feed.title, url: feed.url, newArticlesCount: 0, error: msg };
  }
}

const CRON_ERROR_BACKOFF_MS = 60 * 60 * 1000; // 60 minutes for failing feeds

export async function refreshStaleFeedsForCron(db: D1Database, batchSize = 25): Promise<void> {
  const now = Date.now();
  const proStaleBefore = now - PLAN_LIMITS.pro.cronPollIntervalMs;
  const plusStaleBefore = now - PLAN_LIMITS.plus.cronPollIntervalMs;
  const freeStaleBefore = now - PLAN_LIMITS.free.cronPollIntervalMs;
  const errorStaleBefore = now - CRON_ERROR_BACKOFF_MS;

  const { results: feeds } = await db
    .prepare(
      `SELECT f.id
       FROM (
         SELECT
           f.id,
           f.last_fetched_at,
           f.last_error,
           MAX(CASE u.plan WHEN 'pro' THEN 3 WHEN 'plus' THEN 2 ELSE 1 END) AS tier_rank
         FROM feeds f
         JOIN subscriptions s ON s.feed_id = f.id
         JOIN users u ON u.id = s.user_id
         GROUP BY f.id
       ) f
       WHERE f.last_fetched_at IS NULL
          OR (f.last_error IS NOT NULL AND f.last_fetched_at < ?)
          OR (f.last_error IS NULL AND f.tier_rank = 3 AND f.last_fetched_at < ?)
          OR (f.last_error IS NULL AND f.tier_rank = 2 AND f.last_fetched_at < ?)
          OR (f.last_error IS NULL AND f.tier_rank = 1 AND f.last_fetched_at < ?)
       ORDER BY f.tier_rank DESC, COALESCE(f.last_fetched_at, 0) ASC
       LIMIT ?`
    )
    .bind(errorStaleBefore, proStaleBefore, plusStaleBefore, freeStaleBefore, batchSize)
    .all<{ id: string }>();

  if (feeds && feeds.length > 0) {
    await runWithConcurrency(feeds, 6, (f) => refreshFeedById(db, f.id, false));
  }
}

export async function runCronMaintenance(db: D1Database): Promise<void> {
  const now = Date.now();
  const usageRetentionDate = getUtcDateKey(now - 7 * 24 * 60 * 60 * 1000);
  await db.batch([
    // Prune expired auth sessions
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now),
    // Prune stale daily mobilization usage counters older than 7 days
    db.prepare('DELETE FROM user_daily_usage WHERE usage_date < ?').bind(usageRetentionDate),
  ]);
}
