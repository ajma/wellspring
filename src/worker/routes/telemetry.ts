import { Hono } from 'hono';
import type { AppContext } from '../env';
import { generateId, requireAuth } from '../auth';
import { CACHE_KEYS, CACHE_TTLS, kvGetJson, kvPutJson } from '../cache';
import {
  computeArticlePopularityScore,
  computeFeedSuggestionScore,
  getUtcDayString,
  getWindowCutoffMs,
  getWindowDays,
  normalizePopularWindow,
  sanitizeTelemetryEvent,
  type SanitizedTelemetryEvent,
} from '../telemetry';
import {
  MIN_POPULAR_UNIQUE_READERS,
  MIN_SUGGESTION_OVERLAP_READERS,
  MIN_SUGGESTION_SUBSCRIBERS,
  type FeedSuggestion,
  type PopularArticle,
  type TelemetryEventInput,
} from '../../shared/telemetry';
import { resolveCurrentReaderKey } from '../reader-key';
import { proxyFeedIconUrl } from './favicon';

export const telemetryRoutes = new Hono<AppContext>();
export const discoverRoutes = new Hono<AppContext>();

telemetryRoutes.use('*', requireAuth);
discoverRoutes.use('*', requireAuth);

// Curated open-web directory used as cold-start fallback when fewer than N unsubscribed feeds exist in DB
const CURATED_DIRECTORY: Array<{
  title: string;
  feedUrl: string;
  siteUrl: string;
  description: string;
}> = [
  {
    title: 'Hacker News (Frontpage)',
    feedUrl: 'https://hnrss.org/frontpage',
    siteUrl: 'https://news.ycombinator.com',
    description: 'Top stories from the Hacker News community.',
  },
  {
    title: 'Cloudflare Blog',
    feedUrl: 'https://blog.cloudflare.com/rss/',
    siteUrl: 'https://blog.cloudflare.com',
    description: 'Deep dives on internet architecture, security, and edge computing.',
  },
  {
    title: 'Ars Technica',
    feedUrl: 'https://feeds.arstechnica.com/arstechnica/index',
    siteUrl: 'https://arstechnica.com',
    description: 'In-depth technology, science, and policy journalism.',
  },
  {
    title: 'Simon Willison’s Weblog',
    feedUrl: 'https://simonwillison.net/atom/everything/',
    siteUrl: 'https://simonwillison.net',
    description: 'Practical notes on LLMs, Datasette, SQLite, and web engineering.',
  },
  {
    title: 'Daring Fireball',
    feedUrl: 'https://daringfireball.net/feeds/main',
    siteUrl: 'https://daringfireball.net',
    description: 'John Gruber on Apple, software design, and the open web.',
  },
  {
    title: 'Stratechery',
    feedUrl: 'https://stratechery.com/feed/',
    siteUrl: 'https://stratechery.com',
    description: 'Ben Thompson on the business and strategy of technology.',
  },
  {
    title: 'The Verge',
    feedUrl: 'https://www.theverge.com/rss/index.xml',
    siteUrl: 'https://www.theverge.com',
    description: 'Tech news, product reviews, and digital culture.',
  },
  {
    title: '404 Media',
    feedUrl: 'https://www.404media.co/rss/',
    siteUrl: 'https://www.404media.co',
    description: 'Independent investigative reporting on technology and culture.',
  },
  {
    title: 'Lobsters',
    feedUrl: 'https://lobste.rs/rss',
    siteUrl: 'https://lobste.rs',
    description: 'Computing-focused link aggregation and technical discussion.',
  },
  {
    title: 'Kottke.org',
    feedUrl: 'https://feeds.kottke.org/main',
    siteUrl: 'https://kottke.org',
    description: 'Daily curation of science, design, film, and internet culture since 1998.',
  },
  {
    title: 'Works in Progress',
    feedUrl: 'https://worksinprogress.co/feed/',
    siteUrl: 'https://worksinprogress.co',
    description: 'Long-form essays on scientific and technological progress.',
  },
  {
    title: 'Quanta Magazine',
    feedUrl: 'https://api.quantamagazine.org/feed/',
    siteUrl: 'https://www.quantamagazine.org',
    description: 'Illuminating developments in mathematics, physics, biology, and computer science.',
  },
];

/**
 * Persists a validated batch of telemetry events to the dedicated ANALYTICS_DB
 * and atomically updates daily and per-user engagement rollups.
 */
export async function recordTelemetryEvents(
  analyticsDb: D1Database,
  mainDb: D1Database,
  reader: { period: string; readerKey: string },
  rawEvents: unknown[],
  now = Date.now()
): Promise<number> {
  const sanitized: SanitizedTelemetryEvent[] = [];
  for (const item of rawEvents.slice(0, 50)) {
    const clean = sanitizeTelemetryEvent(item);
    if (clean) sanitized.push(clean);
  }
  if (sanitized.length === 0) return 0;

  // Fill in missing feedId for any article event via a single lookup on main DB
  const missingArticleIds = Array.from(
    new Set(
      sanitized
        .filter((e) => e.articleId && !e.feedId)
        .map((e) => e.articleId as string)
    )
  );
  if (missingArticleIds.length > 0) {
    const placeholders = missingArticleIds.map(() => '?').join(',');
    const { results } = await mainDb
      .prepare(`SELECT id, feed_id FROM articles WHERE id IN (${placeholders})`)
      .bind(...missingArticleIds)
      .all<{ id: string; feed_id: string }>();
    const map = new Map((results ?? []).map((r) => [r.id, r.feed_id]));
    for (const ev of sanitized) {
      if (ev.articleId && !ev.feedId) {
        ev.feedId = map.get(ev.articleId) ?? null;
      }
    }
  }

  // Exclude private newsletter feeds from community analytics / popularity rollups
  const candidateFeedIds = Array.from(
    new Set(sanitized.map((e) => e.feedId).filter((id): id is string => Boolean(id)))
  );
  let filteredEvents = sanitized;
  if (candidateFeedIds.length > 0) {
    const placeholders = candidateFeedIds.map(() => '?').join(',');
    const { results: privateRows } = await mainDb
      .prepare(`SELECT id FROM feeds WHERE id IN (${placeholders}) AND kind = 'newsletter'`)
      .bind(...candidateFeedIds)
      .all<{ id: string }>();
    const privateFeedIds = new Set((privateRows ?? []).map((r) => r.id));
    if (privateFeedIds.size > 0) {
      filteredEvents = sanitized.filter((e) => !e.feedId || !privateFeedIds.has(e.feedId));
    }
  }
  if (filteredEvents.length === 0) return 0;

  const day = getUtcDayString(now);
  const stmts: D1PreparedStatement[] = [];

  for (const ev of filteredEvents) {
    const isOpen = ev.eventType === 'article_open' ? 1 : 0;
    const isOutbound = ev.eventType === 'outbound_click' ? 1 : 0;
    const isStar = ev.eventType === 'article_star' ? 1 : 0;
    const isReadLater = ev.eventType === 'article_read_later' ? 1 : 0;
    const isExtract = ev.eventType === 'article_extract' ? 1 : 0;
    const isSubscribe = ev.eventType === 'feed_subscribe' ? 1 : 0;
    const readMs = ev.eventType === 'article_read_time' ? ev.durationMs : 0;
    const readSession = ev.eventType === 'article_read_time' ? 1 : 0;

    // 1. Raw event log
    stmts.push(
      analyticsDb
        .prepare(
          `INSERT INTO telemetry_events
             (id, reader_key, period, event_type, article_id, feed_id, duration_ms, scroll_depth, surface, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          generateId(),
          reader.readerKey,
          reader.period,
          ev.eventType,
          ev.articleId,
          ev.feedId,
          readMs,
          ev.scrollDepth,
          ev.surface,
          now
        )
    );

    // 2. Per-article daily & per-user rollups
    if (ev.articleId && ev.feedId) {
      stmts.push(
        analyticsDb
          .prepare(
            `INSERT INTO article_engagement_daily
               (article_id, feed_id, day, opens, outbound_clicks, stars, read_laters, extractions, total_read_ms, read_sessions, last_event_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(article_id, day) DO UPDATE SET
               opens = opens + excluded.opens,
               outbound_clicks = outbound_clicks + excluded.outbound_clicks,
               stars = stars + excluded.stars,
               read_laters = read_laters + excluded.read_laters,
               extractions = extractions + excluded.extractions,
               total_read_ms = total_read_ms + excluded.total_read_ms,
               read_sessions = read_sessions + excluded.read_sessions,
               last_event_at = MAX(last_event_at, excluded.last_event_at)`
          )
          .bind(
            ev.articleId,
            ev.feedId,
            day,
            isOpen,
            isOutbound,
            isStar,
            isReadLater,
            isExtract,
            readMs,
            readSession,
            now
          )
      );

      stmts.push(
        analyticsDb
          .prepare(
            `INSERT INTO article_reader_engagement
               (article_id, feed_id, period, reader_key, opens, outbound_clicks, stars, read_laters, total_read_ms, first_seen_at, last_seen_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(article_id, period, reader_key) DO UPDATE SET
               opens = opens + excluded.opens,
               outbound_clicks = outbound_clicks + excluded.outbound_clicks,
               stars = stars + excluded.stars,
               read_laters = read_laters + excluded.read_laters,
               total_read_ms = total_read_ms + excluded.total_read_ms,
               last_seen_at = MAX(last_seen_at, excluded.last_seen_at)`
          )
          .bind(
            ev.articleId,
            ev.feedId,
            reader.period,
            reader.readerKey,
            isOpen,
            isOutbound,
            isStar,
            isReadLater,
            readMs,
            now,
            now
          )
      );
    }

    // 3. Per-feed daily rollup
    if (ev.feedId) {
      stmts.push(
        analyticsDb
          .prepare(
            `INSERT INTO feed_engagement_daily
               (feed_id, day, opens, outbound_clicks, stars, read_laters, subscribes, total_read_ms, read_sessions, last_event_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(feed_id, day) DO UPDATE SET
               opens = opens + excluded.opens,
               outbound_clicks = outbound_clicks + excluded.outbound_clicks,
               stars = stars + excluded.stars,
               read_laters = read_laters + excluded.read_laters,
               subscribes = subscribes + excluded.subscribes,
               total_read_ms = total_read_ms + excluded.total_read_ms,
               read_sessions = read_sessions + excluded.read_sessions,
               last_event_at = MAX(last_event_at, excluded.last_event_at)`
          )
          .bind(
            ev.feedId,
            day,
            isOpen,
            isOutbound,
            isStar,
            isReadLater,
            isSubscribe,
            readMs,
            readSession,
            now
          )
      );
    }
  }

  // Execute in chunks of 80 statements to stay comfortably under D1 batch limits
  for (let i = 0; i < stmts.length; i += 80) {
    await analyticsDb.batch(stmts.slice(i, i + 80));
  }

  return filteredEvents.length;
}

// POST /api/telemetry/events — accepts JSON body or text/plain (navigator.sendBeacon)
telemetryRoutes.post('/events', async (c) => {
  const user = c.get('user');
  if (!c.env.ANALYTICS_DB) {
    return c.json({ ok: false, recorded: 0 });
  }

  let payload: { events?: TelemetryEventInput[] } | null = null;
  try {
    const text = await c.req.text();
    if (text) {
      payload = JSON.parse(text) as { events?: TelemetryEventInput[] };
    }
  } catch {
    return c.json({ error: 'Invalid JSON payload' }, 400);
  }

  const events = Array.isArray(payload?.events) ? payload.events : [];
  if (events.length === 0) {
    return c.json({ ok: true, recorded: 0 });
  }

  // Resolve the anonymous period-scoped reader key. If no salt is obtainable we
  // drop the batch rather than fall back to storing a raw account identifier.
  const reader = await resolveCurrentReaderKey(c.env.CACHE_KV, user.id);
  if (!reader) {
    return c.json({ ok: false, recorded: 0 });
  }

  const recorded = await recordTelemetryEvents(c.env.ANALYTICS_DB, c.env.DB, reader, events);
  return c.json({ ok: true, recorded });
});

// GET /api/discover/popular?window=24h|7d|30d&limit=16
discoverRoutes.get('/popular', async (c) => {
  const user = c.get('user');
  const window = normalizePopularWindow(c.req.query('window'));
  const limit = Math.max(1, Math.min(40, Number(c.req.query('limit')) || 16));
  const now = Date.now();
  const cutoffMs = getWindowCutoffMs(window, now);
  const startDay = getUtcDayString(now - getWindowDays(window) * 86_400_000);

  // 1. Fetch user's subscribed feed IDs so the UI knows whether to show a "+ Follow" button
  const { results: subRows } = await c.env.DB.prepare(
    'SELECT feed_id FROM subscriptions WHERE user_id = ?'
  )
    .bind(user.id)
    .all<{ feed_id: string }>();
  const subscribedFeedIds = new Set((subRows ?? []).map((r) => r.feed_id));

  // Fast path: check CACHE_KV for the global top-40 scored list for this window
  const popularCacheKey = CACHE_KEYS.popularArticles(getWindowDays(window), 40);
  const cachedPopular = await kvGetJson<PopularArticle[]>(c.env.CACHE_KV, popularCacheKey);
  if (cachedPopular) {
    return c.json({
      window,
      articles: cachedPopular.slice(0, limit).map((a) => ({
        ...a,
        isSubscribed: subscribedFeedIds.has(a.feedId),
      })),
    });
  }

  // 2. Aggregate engagement from ANALYTICS_DB
  interface AggRow {
    article_id: string;
    feed_id: string;
    opens: number;
    outbound_clicks: number;
    stars: number;
    read_laters: number;
    extractions: number;
    total_read_ms: number;
    last_event_at: number;
  }

  const aggRes = c.env.ANALYTICS_DB
    ? await c.env.ANALYTICS_DB.prepare(
        `SELECT
           article_id,
           feed_id,
           SUM(opens) AS opens,
           SUM(outbound_clicks) AS outbound_clicks,
           SUM(stars) AS stars,
           SUM(read_laters) AS read_laters,
           SUM(extractions) AS extractions,
           SUM(total_read_ms) AS total_read_ms,
           MAX(last_event_at) AS last_event_at
         FROM article_engagement_daily
         WHERE day >= ? AND last_event_at >= ?
         GROUP BY article_id, feed_id
         ORDER BY (SUM(opens) + SUM(outbound_clicks) * 2 + SUM(stars) * 3 + SUM(total_read_ms) / 30000) DESC
         LIMIT 120`
      )
        .bind(startDay, cutoffMs)
        .all<AggRow>()
    : { results: [] as AggRow[] };

  const aggRows = aggRes.results ?? [];

  if (aggRows.length === 0) {
    return c.json({ window, articles: [] as PopularArticle[] });
  }

  const articleIds = aggRows.map((r) => r.article_id);
  const placeholders = articleIds.map(() => '?').join(',');

  // Fetch distinct reader counts per article from ANALYTICS_DB
  const readerRes = await c.env.ANALYTICS_DB.prepare(
    `SELECT article_id, COUNT(DISTINCT reader_key) AS unique_readers
     FROM article_reader_engagement
     WHERE article_id IN (${placeholders}) AND last_seen_at >= ?
     GROUP BY article_id`
  )
    .bind(...articleIds, cutoffMs)
    .all<{ article_id: string; unique_readers: number }>();
  const uniqueReadersMap = new Map(
    (readerRes.results ?? []).map((r) => [r.article_id, r.unique_readers])
  );

  // Enrich with article + feed metadata from main DB
  interface ArticleMetaRow {
    id: string;
    feed_id: string;
    feed_title: string;
    feed_url: string;
    feed_icon_url: string | null;
    site_url: string | null;
    title: string;
    url: string;
    author: string | null;
    summary: string;
    thumbnail_url: string | null;
    published_at: number;
  }

  const metaRes = await c.env.DB.prepare(
    `SELECT
       a.id,
       a.feed_id,
       f.title AS feed_title,
       f.url AS feed_url,
       f.icon_url AS feed_icon_url,
       f.site_url,
       a.title,
       a.url,
       a.author,
       a.summary,
       a.thumbnail_url,
       a.published_at
     FROM articles a
     JOIN feeds f ON f.id = a.feed_id
     WHERE a.id IN (${placeholders}) AND COALESCE(f.kind, 'rss') = 'rss'`
  )
    .bind(...articleIds)
    .all<ArticleMetaRow>();

  const metaMap = new Map((metaRes.results ?? []).map((m) => [m.id, m]));

  const scored: PopularArticle[] = [];
  for (const row of aggRows) {
    const meta = metaMap.get(row.article_id);
    if (!meta) continue;
    const distinctReaders = uniqueReadersMap.get(row.article_id) ?? 0;
    // k-anonymity floor: below this, "popular" would describe identifiable individuals
    // rather than a crowd, so the article is withheld entirely.
    if (distinctReaders < MIN_POPULAR_UNIQUE_READERS) continue;
    const uniqueReaders = Math.max(1, distinctReaders);
    const totalReadSec = Math.round((row.total_read_ms || 0) / 1000);
    const avgReadSec = Math.round(totalReadSec / uniqueReaders);
    const score = computeArticlePopularityScore({
      uniqueReaders,
      opens: row.opens,
      outboundClicks: row.outbound_clicks,
      stars: row.stars,
      readLaters: row.read_laters,
      extractions: row.extractions,
      totalReadMs: row.total_read_ms,
      publishedAt: meta.published_at,
      now,
    });

    scored.push({
      articleId: meta.id,
      feedId: meta.feed_id,
      feedTitle: meta.feed_title,
      feedUrl: meta.feed_url,
      feedIconUrl: proxyFeedIconUrl(meta.feed_id, meta.feed_icon_url),
      siteUrl: meta.site_url,
      title: meta.title,
      url: meta.url,
      author: meta.author,
      summary: meta.summary,
      thumbnailUrl: meta.thumbnail_url,
      publishedAt: meta.published_at,
      isSubscribed: subscribedFeedIds.has(meta.feed_id),
      metrics: {
        uniqueReaders,
        opens: row.opens,
        outboundClicks: row.outbound_clicks,
        stars: row.stars,
        readLaters: row.read_laters,
        avgReadSec,
        totalReadSec,
        score,
      },
    });
  }

  scored.sort((a, b) => b.metrics.score - a.metrics.score || b.publishedAt - a.publishedAt);
  const top40 = scored.slice(0, 40);
  await kvPutJson(
    c.env.CACHE_KV,
    popularCacheKey,
    top40.map((a) => ({ ...a, isSubscribed: false })),
    CACHE_TTLS.popularArticlesSeconds
  );
  return c.json({ window, articles: top40.slice(0, limit) });
});

// GET /api/discover/suggestions?limit=10
discoverRoutes.get('/suggestions', async (c) => {
  const user = c.get('user');
  const limit = Math.max(1, Math.min(24, Number(c.req.query('limit')) || 10));
  const now = Date.now();
  const startDay = getUtcDayString(now - 30 * 86_400_000);
  const cutoff30d = now - 30 * 86_400_000;

  // User's existing subscriptions (by ID and normalized URL)
  const { results: mySubs } = await c.env.DB.prepare(
    `SELECT f.id, f.url AS feed_url FROM subscriptions s JOIN feeds f ON f.id = s.feed_id WHERE s.user_id = ?`
  )
    .bind(user.id)
    .all<{ id: string; feed_url: string }>();

  const subscribedIds = new Set((mySubs ?? []).map((r) => r.id));
  const subscribedUrls = new Set(
    (mySubs ?? []).map((r) => r.feed_url.trim().toLowerCase().replace(/\/+$/, ''))
  );

  // Candidate feeds in main DB not followed by this user, with subscriber & collaborative overlap counts
  interface CandidateFeedRow {
    id: string;
    title: string;
    feed_url: string;
    site_url: string | null;
    description: string | null;
    icon_url: string | null;
    subscriber_count: number;
    overlap_readers: number;
  }

  const { results: candidates } = await c.env.DB.prepare(
    `SELECT
       f.id,
       f.title,
       f.url AS feed_url,
       f.site_url,
       f.description,
       f.icon_url,
       COUNT(DISTINCT s.user_id) AS subscriber_count,
       COUNT(DISTINCT CASE
         WHEN s.user_id IN (
           SELECT DISTINCT s2.user_id
           FROM subscriptions s2
           WHERE s2.user_id != ?
             AND s2.feed_id IN (SELECT feed_id FROM subscriptions WHERE user_id = ?)
         ) THEN s.user_id
         ELSE NULL
       END) AS overlap_readers
     FROM feeds f
     LEFT JOIN subscriptions s ON s.feed_id = f.id
     WHERE (f.last_error IS NULL OR f.last_error = '')
       AND COALESCE(f.kind, 'rss') = 'rss'
       AND f.id NOT IN (SELECT feed_id FROM subscriptions WHERE user_id = ?)
     GROUP BY f.id
     HAVING COUNT(DISTINCT s.user_id) >= ?
     ORDER BY overlap_readers DESC, subscriber_count DESC, f.created_at DESC
     LIMIT 80`
  )
    .bind(user.id, user.id, user.id, MIN_SUGGESTION_SUBSCRIBERS)
    .all<CandidateFeedRow>();

  const candidateRows = candidates ?? [];

  // Pull 30d engagement from ANALYTICS_DB for candidate feeds
  const engagementMap = new Map<
    string,
    { opens: number; clicks: number; stars: number; readMs: number; readers: number }
  >();

  if (c.env.ANALYTICS_DB && candidateRows.length > 0) {
    const ids = candidateRows.map((r) => r.id);
    const placeholders = ids.map(() => '?').join(',');
    const [dailyRes, readerRes] = await Promise.all([
      c.env.ANALYTICS_DB.prepare(
        `SELECT
           feed_id,
           SUM(opens) AS opens,
           SUM(outbound_clicks) AS outbound_clicks,
           SUM(stars) AS stars,
           SUM(total_read_ms) AS total_read_ms
         FROM feed_engagement_daily
         WHERE day >= ? AND feed_id IN (${placeholders})
         GROUP BY feed_id`
      )
        .bind(startDay, ...ids)
        .all<{
          feed_id: string;
          opens: number;
          outbound_clicks: number;
          stars: number;
          total_read_ms: number;
        }>(),
      c.env.ANALYTICS_DB.prepare(
        `SELECT feed_id, COUNT(DISTINCT reader_key) AS unique_readers
         FROM article_reader_engagement
         WHERE last_seen_at >= ? AND feed_id IN (${placeholders})
         GROUP BY feed_id`
      )
        .bind(cutoff30d, ...ids)
        .all<{ feed_id: string; unique_readers: number }>(),
    ]);

    const readersByFeed = new Map(
      (readerRes.results ?? []).map((r) => [r.feed_id, r.unique_readers])
    );

    for (const row of dailyRes.results ?? []) {
      engagementMap.set(row.feed_id, {
        opens: row.opens || 0,
        clicks: row.outbound_clicks || 0,
        stars: row.stars || 0,
        readMs: row.total_read_ms || 0,
        readers: readersByFeed.get(row.feed_id) ?? 0,
      });
    }
  }

  const suggestions: FeedSuggestion[] = [];
  const seenUrls = new Set<string>(subscribedUrls);

  for (const row of candidateRows) {
    if (subscribedIds.has(row.id)) continue;
    // Min-support floor: a feed followed by only a handful of readers would expose
    // those readers' libraries, so it is not surfaced as a community suggestion.
    if (row.subscriber_count < MIN_SUGGESTION_SUBSCRIBERS) continue;
    const normUrl = row.feed_url.trim().toLowerCase().replace(/\/+$/, '');
    if (seenUrls.has(normUrl)) continue;
    seenUrls.add(normUrl);

    // The collaborative signal only contributes once the overlap cohort is large
    // enough that it cannot be attributed to specific readers.
    const overlapReaders =
      row.overlap_readers >= MIN_SUGGESTION_OVERLAP_READERS ? row.overlap_readers : 0;

    const eng = engagementMap.get(row.id) ?? {
      opens: 0,
      clicks: 0,
      stars: 0,
      readMs: 0,
      readers: 0,
    };

    const { score, avgReadSec, reason } = computeFeedSuggestionScore({
      subscriberCount: row.subscriber_count,
      overlapReaders,
      recentReaders: eng.readers,
      opens30d: eng.opens,
      outboundClicks30d: eng.clicks,
      stars30d: eng.stars,
      totalReadMs30d: eng.readMs,
    });

    suggestions.push({
      feedId: row.id,
      title: row.title,
      feedUrl: row.feed_url,
      siteUrl: row.site_url,
      description: row.description,
      iconUrl: proxyFeedIconUrl(row.id, row.icon_url),
      subscriberCount: row.subscriber_count,
      overlapReaders,
      recentReaders: eng.readers,
      avgReadSec,
      opens30d: eng.opens,
      outboundClicks30d: eng.clicks,
      stars30d: eng.stars,
      score,
      reason,
    });
  }

  suggestions.sort((a, b) => b.score - a.score || b.subscriberCount - a.subscriberCount);

  // Fill remaining slots with curated open-web picks not yet followed (helpful on new/small instances)
  if (suggestions.length < limit) {
    for (const pick of CURATED_DIRECTORY) {
      if (suggestions.length >= limit) break;
      const normUrl = pick.feedUrl.trim().toLowerCase().replace(/\/+$/, '');
      if (seenUrls.has(normUrl)) continue;
      seenUrls.add(normUrl);
      suggestions.push({
        feedId: null,
        title: pick.title,
        feedUrl: pick.feedUrl,
        siteUrl: pick.siteUrl,
        description: pick.description,
        iconUrl: null,
        subscriberCount: 0,
        overlapReaders: 0,
        recentReaders: 0,
        avgReadSec: 0,
        opens30d: 0,
        outboundClicks30d: 0,
        stars30d: 0,
        score: 0,
        reason: 'Curated open-web pick',
      });
    }
  }

  return c.json({ suggestions: suggestions.slice(0, limit) });
});
