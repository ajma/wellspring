/**
 * Monthly aggregate analytics archive stored as gzipped JSON in R2
 * (`analytics/monthly/YYYY-MM.json.gz`).
 *
 * Only stores platform-wide aggregate totals and per-day rollups from
 * `article_engagement_daily` and `feed_engagement_daily`. Never reads or writes
 * `user_id`, `reader_key`, or sub-threshold per-item counts.
 */

export interface MonthlyAnalyticsDayRow {
  day: string;
  opens: number;
  outboundClicks: number;
  stars: number;
  readLaters: number;
  extractions: number;
  subscribes: number;
  totalReadMs: number;
  readSessions: number;
  activeArticles: number;
  activeFeeds: number;
}

export interface MonthlyAnalyticsSnapshot {
  month: string; // YYYY-MM (UTC)
  generatedAt: number;
  totals: {
    opens: number;
    outboundClicks: number;
    stars: number;
    readLaters: number;
    extractions: number;
    subscribes: number;
    totalReadMs: number;
    readSessions: number;
    distinctArticles: number;
    distinctFeeds: number;
  };
  daily: MonthlyAnalyticsDayRow[];
}

export interface MonthlyArchiveResult {
  month: string;
  key: string;
  written: boolean;
  bytes: number;
}

/** Returns the previous completed UTC calendar month as `YYYY-MM`. */
export function getPreviousUtcMonth(now = Date.now()): string {
  const d = new Date(now);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth(); // 0-indexed (0 = Jan)
  const prevYear = month === 0 ? year - 1 : year;
  const prevMonth = month === 0 ? 12 : month;
  return `${prevYear}-${String(prevMonth).padStart(2, '0')}`;
}

export function monthlyAnalyticsKey(month: string): string {
  return `analytics/monthly/${month}.json.gz`;
}

async function gzipPayload(payload: MonthlyAnalyticsSnapshot): Promise<Uint8Array> {
  const jsonBytes = new TextEncoder().encode(JSON.stringify(payload));
  if (typeof CompressionStream === 'undefined') {
    return jsonBytes;
  }
  const stream = new Blob([jsonBytes])
    .stream()
    .pipeThrough(new CompressionStream('gzip'));
  const compressed = await new Response(stream).arrayBuffer();
  return new Uint8Array(compressed);
}

/**
 * Idempotently archives the previous completed UTC month's aggregate engagement
 * metrics from `ANALYTICS_DB` into `CONTENT_BUCKET` at `analytics/monthly/YYYY-MM.json.gz`.
 *
 * Safe to invoke from Cron: checks `bucket.head(key)` first and exits immediately
 * if that month has already been archived.
 */
export async function archiveCompletedMonthAnalyticsToR2(
  analyticsDb: D1Database | undefined,
  bucket: R2Bucket | undefined,
  now = Date.now()
): Promise<MonthlyArchiveResult | null> {
  if (!analyticsDb || !bucket) return null;

  const month = getPreviousUtcMonth(now);
  const key = monthlyAnalyticsKey(month);

  try {
    const existing = await bucket.head(key);
    if (existing) {
      return { month, key, written: false, bytes: existing.size ?? 0 };
    }

    const startDay = `${month}-01`;
    const endDay = `${month}-31`;

    const [articleTotals, feedTotals, articleDailyRes, feedDailyRes] = await Promise.all([
      analyticsDb
        .prepare(
          `SELECT
             COALESCE(SUM(opens), 0) AS opens,
             COALESCE(SUM(outbound_clicks), 0) AS outbound_clicks,
             COALESCE(SUM(stars), 0) AS stars,
             COALESCE(SUM(read_laters), 0) AS read_laters,
             COALESCE(SUM(extractions), 0) AS extractions,
             COALESCE(SUM(total_read_ms), 0) AS total_read_ms,
             COALESCE(SUM(read_sessions), 0) AS read_sessions,
             COUNT(DISTINCT article_id) AS distinct_articles
           FROM article_engagement_daily
           WHERE day >= ? AND day <= ?`
        )
        .bind(startDay, endDay)
        .first<{
          opens: number;
          outbound_clicks: number;
          stars: number;
          read_laters: number;
          extractions: number;
          total_read_ms: number;
          read_sessions: number;
          distinct_articles: number;
        }>(),
      analyticsDb
        .prepare(
          `SELECT
             COALESCE(SUM(subscribes), 0) AS subscribes,
             COUNT(DISTINCT feed_id) AS distinct_feeds
           FROM feed_engagement_daily
           WHERE day >= ? AND day <= ?`
        )
        .bind(startDay, endDay)
        .first<{
          subscribes: number;
          distinct_feeds: number;
        }>(),
      analyticsDb
        .prepare(
          `SELECT
             day,
             COALESCE(SUM(opens), 0) AS opens,
             COALESCE(SUM(outbound_clicks), 0) AS outbound_clicks,
             COALESCE(SUM(stars), 0) AS stars,
             COALESCE(SUM(read_laters), 0) AS read_laters,
             COALESCE(SUM(extractions), 0) AS extractions,
             COALESCE(SUM(total_read_ms), 0) AS total_read_ms,
             COALESCE(SUM(read_sessions), 0) AS read_sessions,
             COUNT(DISTINCT article_id) AS active_articles
           FROM article_engagement_daily
           WHERE day >= ? AND day <= ?
           GROUP BY day
           ORDER BY day ASC`
        )
        .bind(startDay, endDay)
        .all<{
          day: string;
          opens: number;
          outbound_clicks: number;
          stars: number;
          read_laters: number;
          extractions: number;
          total_read_ms: number;
          read_sessions: number;
          active_articles: number;
        }>(),
      analyticsDb
        .prepare(
          `SELECT
             day,
             COALESCE(SUM(subscribes), 0) AS subscribes,
             COUNT(DISTINCT feed_id) AS active_feeds
           FROM feed_engagement_daily
           WHERE day >= ? AND day <= ?
           GROUP BY day
           ORDER BY day ASC`
        )
        .bind(startDay, endDay)
        .all<{
          day: string;
          subscribes: number;
          active_feeds: number;
        }>(),
    ]);

    const dayMap = new Map<string, MonthlyAnalyticsDayRow>();
    for (const row of articleDailyRes.results ?? []) {
      dayMap.set(row.day, {
        day: row.day,
        opens: Number(row.opens || 0),
        outboundClicks: Number(row.outbound_clicks || 0),
        stars: Number(row.stars || 0),
        readLaters: Number(row.read_laters || 0),
        extractions: Number(row.extractions || 0),
        subscribes: 0,
        totalReadMs: Number(row.total_read_ms || 0),
        readSessions: Number(row.read_sessions || 0),
        activeArticles: Number(row.active_articles || 0),
        activeFeeds: 0,
      });
    }
    for (const row of feedDailyRes.results ?? []) {
      const existingDay = dayMap.get(row.day);
      if (existingDay) {
        existingDay.subscribes = Number(row.subscribes || 0);
        existingDay.activeFeeds = Number(row.active_feeds || 0);
      } else {
        dayMap.set(row.day, {
          day: row.day,
          opens: 0,
          outboundClicks: 0,
          stars: 0,
          readLaters: 0,
          extractions: 0,
          subscribes: Number(row.subscribes || 0),
          totalReadMs: 0,
          readSessions: 0,
          activeArticles: 0,
          activeFeeds: Number(row.active_feeds || 0),
        });
      }
    }

    const daily = Array.from(dayMap.values()).sort((a, b) => a.day.localeCompare(b.day));

    const snapshot: MonthlyAnalyticsSnapshot = {
      month,
      generatedAt: now,
      totals: {
        opens: Number(articleTotals?.opens || 0),
        outboundClicks: Number(articleTotals?.outbound_clicks || 0),
        stars: Number(articleTotals?.stars || 0),
        readLaters: Number(articleTotals?.read_laters || 0),
        extractions: Number(articleTotals?.extractions || 0),
        subscribes: Number(feedTotals?.subscribes || 0),
        totalReadMs: Number(articleTotals?.total_read_ms || 0),
        readSessions: Number(articleTotals?.read_sessions || 0),
        distinctArticles: Number(articleTotals?.distinct_articles || 0),
        distinctFeeds: Number(feedTotals?.distinct_feeds || 0),
      },
      daily,
    };

    const compressed = await gzipPayload(snapshot);
    await bucket.put(key, compressed, {
      httpMetadata: {
        contentType: 'application/json',
        contentEncoding: 'gzip',
      },
      customMetadata: {
        month,
        generatedAt: String(now),
      },
    });

    return { month, key, written: true, bytes: compressed.byteLength };
  } catch {
    return null;
  }
}
