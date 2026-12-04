import { describe, expect, it } from 'vitest';
import {
  archiveCompletedMonthAnalyticsToR2,
  getPreviousUtcMonth,
  monthlyAnalyticsKey,
  type MonthlyAnalyticsSnapshot,
} from '../src/worker/analytics-archive';

async function gunzipToJson(bytes: Uint8Array): Promise<MonthlyAnalyticsSnapshot> {
  const isGzip = bytes.byteLength >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  if (isGzip && typeof DecompressionStream !== 'undefined') {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream('gzip'));
    const text = await new Response(stream).text();
    return JSON.parse(text) as MonthlyAnalyticsSnapshot;
  }
  return JSON.parse(new TextDecoder().decode(bytes)) as MonthlyAnalyticsSnapshot;
}

function createMemoryBucket() {
  const objects = new Map<string, { body: Uint8Array; httpMetadata?: Record<string, string> }>();
  let putCount = 0;
  let headCount = 0;

  const bucket = {
    head: async (key: string) => {
      headCount += 1;
      const obj = objects.get(key);
      return obj ? { key, size: obj.body.byteLength } : null;
    },
    put: async (
      key: string,
      value: ArrayBuffer | ArrayBufferView | string,
      options?: { httpMetadata?: Record<string, string> }
    ) => {
      putCount += 1;
      const body =
        typeof value === 'string'
          ? new TextEncoder().encode(value)
          : value instanceof ArrayBuffer
            ? new Uint8Array(value)
            : new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
      objects.set(key, { body, httpMetadata: options?.httpMetadata });
      return { key, size: body.byteLength };
    },
  } as unknown as R2Bucket;

  return {
    bucket,
    objects,
    getPutCount: () => putCount,
    getHeadCount: () => headCount,
  };
}

function createMockAnalyticsDb() {
  const queries: Array<{ sql: string; args: unknown[] }> = [];
  const db = {
    prepare(sql: string) {
      return {
        bind: (...args: unknown[]) => {
          queries.push({ sql, args });
          return {
            first: async () => {
              if (sql.includes('FROM article_engagement_daily')) {
                return {
                  opens: 420,
                  outbound_clicks: 85,
                  stars: 30,
                  read_laters: 18,
                  extractions: 12,
                  total_read_ms: 900_000,
                  read_sessions: 150,
                  distinct_articles: 95,
                };
              }
              return { subscribes: 24, distinct_feeds: 19 };
            },
            all: async () => {
              if (sql.includes('FROM article_engagement_daily')) {
                return {
                  results: [
                    {
                      day: '2026-11-01',
                      opens: 200,
                      outbound_clicks: 40,
                      stars: 15,
                      read_laters: 10,
                      extractions: 5,
                      total_read_ms: 400_000,
                      read_sessions: 70,
                      active_articles: 50,
                    },
                    {
                      day: '2026-11-02',
                      opens: 220,
                      outbound_clicks: 45,
                      stars: 15,
                      read_laters: 8,
                      extractions: 7,
                      total_read_ms: 500_000,
                      read_sessions: 80,
                      active_articles: 60,
                    },
                  ],
                };
              }
              return {
                results: [
                  { day: '2026-11-01', subscribes: 10, active_feeds: 12 },
                  { day: '2026-11-03', subscribes: 14, active_feeds: 11 },
                ],
              };
            },
          };
        },
      };
    },
  } as unknown as D1Database;

  return { db, queries };
}

describe('Monthly R2 analytics archive', () => {
  it('computes the previous UTC month including January year rollover', () => {
    expect(getPreviousUtcMonth(Date.UTC(2026, 11, 3, 12, 0, 0))).toBe('2026-11');
    expect(getPreviousUtcMonth(Date.UTC(2027, 0, 1, 0, 5, 0))).toBe('2026-12');
    expect(monthlyAnalyticsKey('2026-11')).toBe('analytics/monthly/2026-11.json.gz');
  });

  it('archives aggregate rollups to R2 once and is idempotent on repeat runs', async () => {
    const { db, queries } = createMockAnalyticsDb();
    const { bucket, objects, getPutCount, getHeadCount } = createMemoryBucket();
    const now = Date.UTC(2026, 11, 3, 8, 0, 0); // 2026-12-03 UTC -> archives 2026-11

    const first = await archiveCompletedMonthAnalyticsToR2(db, bucket, now);
    expect(first).not.toBeNull();
    expect(first?.month).toBe('2026-11');
    expect(first?.key).toBe('analytics/monthly/2026-11.json.gz');
    expect(first?.written).toBe(true);
    expect(getPutCount()).toBe(1);

    // Queries only read aggregate rollup tables and never touch user_id or reader_key
    expect(queries.length).toBe(4);
    for (const q of queries) {
      expect(q.sql).not.toContain('user_id');
      expect(q.sql).not.toContain('reader_key');
      expect(q.sql).not.toContain('telemetry_events');
      expect(q.args).toEqual(['2026-11-01', '2026-11-31']);
    }

    const stored = objects.get('analytics/monthly/2026-11.json.gz');
    expect(stored).toBeDefined();
    expect(stored?.httpMetadata).toEqual({
      contentType: 'application/json',
      contentEncoding: 'gzip',
    });

    const parsed = await gunzipToJson(stored!.body);
    expect(parsed.month).toBe('2026-11');
    expect(parsed.totals).toEqual({
      opens: 420,
      outboundClicks: 85,
      stars: 30,
      readLaters: 18,
      extractions: 12,
      subscribes: 24,
      totalReadMs: 900_000,
      readSessions: 150,
      distinctArticles: 95,
      distinctFeeds: 19,
    });
    expect(parsed.daily.map((d) => d.day)).toEqual(['2026-11-01', '2026-11-02', '2026-11-03']);
    expect(parsed.daily[0].subscribes).toBe(10);
    expect(parsed.daily[2].opens).toBe(0);
    expect(parsed.daily[2].subscribes).toBe(14);

    // Second run sees existing R2 object via head() and skips D1 queries + R2 put
    const queryCountAfterFirst = queries.length;
    const second = await archiveCompletedMonthAnalyticsToR2(db, bucket, now);
    expect(second?.written).toBe(false);
    expect(getPutCount()).toBe(1);
    expect(getHeadCount()).toBe(2);
    expect(queries.length).toBe(queryCountAfterFirst);
  });

  it('returns null gracefully when bindings are missing', async () => {
    const { db } = createMockAnalyticsDb();
    const { bucket } = createMemoryBucket();
    expect(await archiveCompletedMonthAnalyticsToR2(undefined, bucket)).toBeNull();
    expect(await archiveCompletedMonthAnalyticsToR2(db, undefined)).toBeNull();
  });
});
