import { describe, expect, it } from 'vitest';
import {
  MIN_POPULAR_UNIQUE_READERS,
  MIN_SUGGESTION_OVERLAP_READERS,
  MIN_SUGGESTION_SUBSCRIBERS,
  TELEMETRY_RAW_RETENTION_DAYS,
} from '../src/shared/telemetry';
import { computeFeedSuggestionScore } from '../src/worker/telemetry';
import {
  READER_PERIOD_MS,
  deriveReaderKey,
  getNextReaderPeriod,
  getPreviousReaderPeriod,
  getReaderPeriod,
  getOrCreateReaderSalt,
  preseedNextReaderSalt,
  purgeReaderAnalytics,
  resolveCurrentReaderKey,
} from '../src/worker/reader-key';
import { pruneRawTelemetry } from '../src/worker/feeds-service';
import { discoverRoutes, recordTelemetryEvents, telemetryRoutes } from '../src/worker/routes/telemetry';
import type { Env } from '../src/worker/env';

/** Minimal in-memory KV stub supporting the subset of the API reader-key uses. */
function createKv() {
  const store = new Map<string, string>();
  let putCount = 0;
  return {
    store,
    getPutCount: () => putCount,
    kv: {
      get: async (key: string) => store.get(key) ?? null,
      put: async (key: string, value: string) => {
        putCount += 1;
        store.set(key, value);
      },
      delete: async (key: string) => {
        store.delete(key);
      },
    } as unknown as KVNamespace,
  };
}

/** Captures every SQL statement and its bindings without needing a live D1. */
function createRecordingDb() {
  const calls: Array<{ sql: string; args: unknown[] }> = [];
  const db = {
    prepare(sql: string) {
      return {
        bind: (...args: unknown[]) => {
          calls.push({ sql, args });
          return {
            run: async () => ({ meta: { changes: 1 } }),
            all: async () => ({ results: [] }),
            first: async () => null,
          };
        },
      };
    },
    batch: async () => [],
  } as unknown as D1Database;
  return { db, calls };
}

describe('Reader-key anonymization', () => {
  it('derives a stable key within a period and a different key under a rotated salt', async () => {
    const keyA = await deriveReaderKey('user-1', 'salt-one');
    const keyAgain = await deriveReaderKey('user-1', 'salt-one');
    const keyRotated = await deriveReaderKey('user-1', 'salt-two');
    const keyOther = await deriveReaderKey('user-2', 'salt-one');

    expect(keyA).toBe(keyAgain); // dedup works inside a period
    expect(keyA).not.toBe(keyRotated); // unlinkable after rotation
    expect(keyA).not.toBe(keyOther); // distinct readers stay distinct
    expect(keyA).not.toContain('user-1'); // never embeds the account id
    expect(keyA).toMatch(/^[0-9a-f]{32}$/);
  });

  it('rotates weekly, keeps salts only in KV, and pre-seeds next period 24h before rollover', async () => {
    const t0 = Math.floor(1_700_000_000_000 / READER_PERIOD_MS) * READER_PERIOD_MS;
    const p0 = getReaderPeriod(t0);
    const p1 = getReaderPeriod(t0 + READER_PERIOD_MS);
    expect(p0).toBe(getReaderPeriod(t0 + READER_PERIOD_MS - 1));
    expect(p0).not.toBe(p1);
    expect(getPreviousReaderPeriod(p1)).toBe(p0);
    expect(getNextReaderPeriod(p0)).toBe(p1);

    const { kv, store, getPutCount } = createKv();
    const salt = await getOrCreateReaderSalt(kv, p0);
    expect(salt).toMatch(/^[0-9a-f]{64}$/);
    expect(await getOrCreateReaderSalt(kv, p0)).toBe(salt); // reused, not regenerated
    expect([...store.keys()]).toEqual([`telemetry:readersalt:${p0}`]);

    // Early in the week (>24h left): preseed is a no-op
    expect(await preseedNextReaderSalt(kv, t0 + 1_000)).toBe(false);
    expect(store.has(`telemetry:readersalt:${p1}`)).toBe(false);

    // Within 24h of rollover: preseed creates next week's salt once and never overwrites it
    const within24h = t0 + READER_PERIOD_MS - 60 * 60 * 1000;
    expect(await preseedNextReaderSalt(kv, within24h)).toBe(true);
    const nextSalt = store.get(`telemetry:readersalt:${p1}`);
    expect(nextSalt).toMatch(/^[0-9a-f]{64}$/);
    const putsAfterSeed = getPutCount();
    expect(await preseedNextReaderSalt(kv, within24h + 300_000)).toBe(true);
    expect(store.get(`telemetry:readersalt:${p1}`)).toBe(nextSalt);
    expect(getPutCount()).toBe(putsAfterSeed);
  });

  it('refuses to resolve a reader key without KV rather than falling back to a user id', async () => {
    expect(await resolveCurrentReaderKey(undefined, 'user-1')).toBeNull();
  });
});

describe('No account identifier reaches the analytics database', () => {
  it('writes only reader_key and period — never user_id or per-reader scroll depth', async () => {
    const { db, calls } = createRecordingDb();
    const mainDb = {
      prepare: () => ({
        bind: () => ({ all: async () => ({ results: [] }), first: async () => null }),
      }),
    } as unknown as D1Database;

    const userId = 'user-sensitive-id';
    const readerKey = await deriveReaderKey(userId, 'period-salt');
    const recorded = await recordTelemetryEvents(
      db,
      mainDb,
      { period: 'w42', readerKey },
      [
        { eventType: 'article_open', articleId: 'a1', feedId: 'f1', surface: 'list' },
        {
          eventType: 'article_read_time',
          articleId: 'a1',
          feedId: 'f1',
          durationMs: 30_000,
          scrollDepth: 80,
        },
      ]
    );
    expect(recorded).toBe(2);
    expect(calls.length).toBeGreaterThan(0);

    for (const { sql, args } of calls) {
      expect(sql).not.toContain('user_id');
      expect(sql).not.toContain('article_user_engagement');
      expect(args).not.toContain(userId);
    }
    const rollup = calls.find((c) => c.sql.includes('article_reader_engagement'));
    expect(rollup).toBeDefined();
    expect(rollup?.args).toContain(readerKey);
    expect(rollup?.args).toContain('w42');
    expect(rollup?.sql).not.toContain('max_scroll_depth');
  });

  it('drops telemetry batches on POST /events when KV is unavailable', async () => {
    const now = Date.now();
    const { db: analyticsDb, calls: analyticsCalls } = createRecordingDb();
    const mainDb = {
      prepare: () => ({
        bind: () => ({
          first: async () => ({
            id: 'u-1',
            email: 'reader@example.com',
            username: 'Reader',
            handle: null,
            bio: null,
            profile_public: 0,
            profile_show_blogroll: 0,
            profile_show_starred: 0,
            profile_show_stats: 0,
            is_admin: 0,
            plan: 'free',
            plan_status: 'active',
            plan_expires_at: null,
            preferences_json: '{}',
            created_at: now,
            expires_at: now + 3_600_000,
          }),
          all: async () => ({ results: [] }),
        }),
      }),
    } as unknown as D1Database;

    const env = {
      DB: mainDb,
      ANALYTICS_DB: analyticsDb,
      OPS_DB: {} as D1Database,
      CONTENT_BUCKET: {} as R2Bucket,
      CACHE_KV: undefined as unknown as KVNamespace,
    } as Env;

    const res = await telemetryRoutes.request(
      '/events',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: 'wellspring_session=s1' },
        body: JSON.stringify({
          events: [{ eventType: 'article_open', articleId: 'a1', feedId: 'f1', surface: 'list' }],
        }),
      },
      env
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: false, recorded: 0 });
    expect(analyticsCalls).toHaveLength(0);
  });
});

describe('Raw telemetry retention & account deletion erasure', () => {
  it('prunes raw events past the retention window and leaves rollups untouched', async () => {
    const { db, calls } = createRecordingDb();
    const now = 1_700_000_000_000;
    await pruneRawTelemetry(db, now);

    expect(calls).toHaveLength(1);
    expect(calls[0].sql).toContain('DELETE FROM telemetry_events');
    expect(calls[0].sql).not.toContain('engagement');
    expect(calls[0].args[0]).toBe(now - TELEMETRY_RAW_RETENTION_DAYS * 86_400_000);
    expect(await pruneRawTelemetry(undefined, now)).toBe(0);
  });

  it('purges rows for live periods scoped by reader_key and skips expired periods without minting salts', async () => {
    const { db, calls } = createRecordingDb();
    const { kv, store } = createKv();
    const now = Date.now();
    const current = getReaderPeriod(now);

    // No salt in KV -> cannot purge and must not create a salt
    expect(await purgeReaderAnalytics(db, kv, 'user-1', now)).toEqual([]);
    expect(calls).toHaveLength(0);
    expect(store.size).toBe(0);

    // With a live salt -> deletes both raw events and reader rollups using reader_key
    await getOrCreateReaderSalt(kv, current);
    const purged = await purgeReaderAnalytics(db, kv, 'user-1', now);
    expect(purged).toEqual([current]);

    const deletes = calls.filter((c) => c.sql.startsWith('DELETE'));
    expect(deletes).toHaveLength(2);
    for (const d of deletes) {
      expect(d.sql).toContain('period = ? AND reader_key = ?');
      expect(d.args).not.toContain('user-1');
    }
  });
});

describe('k-anonymity floors', () => {
  it('gates overlap, subscriber, and engagement reasons on their k-anonymity floors', () => {
    // Sub-floor overlap & sub-floor recentReaders: must not reveal cohort OR single-reader dwell time
    const belowEngagement = computeFeedSuggestionScore({
      subscriberCount: MIN_SUGGESTION_SUBSCRIBERS,
      overlapReaders: MIN_SUGGESTION_OVERLAP_READERS - 1,
      recentReaders: MIN_POPULAR_UNIQUE_READERS - 1,
      opens30d: 25,
      outboundClicks30d: 5,
      stars30d: 2,
      totalReadMs30d: 25 * 180_000,
    });
    expect(belowEngagement.reason).not.toContain('similar feeds');
    expect(belowEngagement.reason).not.toContain('High engagement');
    expect(belowEngagement.reason).not.toContain('Trending');
    expect(belowEngagement.reason).toBe(`Followed by ${MIN_SUGGESTION_SUBSCRIBERS} readers`);

    // At overlap floor: cohort is large enough to name
    const atOverlap = computeFeedSuggestionScore({
      subscriberCount: MIN_SUGGESTION_SUBSCRIBERS,
      overlapReaders: MIN_SUGGESTION_OVERLAP_READERS,
      recentReaders: 0,
      opens30d: 0,
      outboundClicks30d: 0,
      stars30d: 0,
      totalReadMs30d: 0,
    });
    expect(atOverlap.reason).toContain('similar feeds');

    // Below subscriber floor: never names any count
    for (let n = 0; n < MIN_SUGGESTION_SUBSCRIBERS; n += 1) {
      const { reason } = computeFeedSuggestionScore({
        subscriberCount: n,
        overlapReaders: 0,
        recentReaders: 0,
        opens30d: 0,
        outboundClicks30d: 0,
        stars30d: 0,
        totalReadMs30d: 0,
      });
      expect(reason).toBe('Recommended feed');
      expect(reason).not.toMatch(/\d/);
    }

    // Floors stay high enough to describe a crowd rather than individuals
    expect(MIN_POPULAR_UNIQUE_READERS).toBeGreaterThanOrEqual(5);
    expect(MIN_SUGGESTION_SUBSCRIBERS).toBeGreaterThanOrEqual(5);
    expect(MIN_SUGGESTION_OVERLAP_READERS).toBeGreaterThanOrEqual(5);
  });

  it('enforces k-anonymity floors at the /discover/popular and /discover/suggestions route boundaries', async () => {
    const now = Date.now();
    const mainSqlCalls: Array<{ sql: string; args: unknown[] }> = [];

    const mainDb = {
      prepare(sql: string) {
        return {
          bind: (...args: unknown[]) => {
            mainSqlCalls.push({ sql, args });
            return {
              first: async () => {
                if (sql.includes('FROM sessions')) {
                  return {
                    id: 'u-1',
                    email: 'reader@example.com',
                    username: 'Reader',
                    handle: null,
                    bio: null,
                    profile_public: 0,
                    profile_show_blogroll: 0,
                    profile_show_starred: 0,
                    profile_show_stats: 0,
                    is_admin: 0,
                    plan: 'plus',
                    plan_status: 'active',
                    plan_expires_at: null,
                    preferences_json: '{}',
                    created_at: now,
                    expires_at: now + 3_600_000,
                  };
                }
                return null;
              },
              all: async () => {
                if (sql.includes('FROM articles a') && sql.includes('JOIN feeds f')) {
                  return {
                    results: [
                      {
                        id: 'art-below',
                        feed_id: 'f1',
                        title: 'Too Few Readers',
                        url: 'https://example.com/below',
                        author: null,
                        summary: 's',
                        thumbnail_url: null,
                        published_at: now - 3_600_000,
                        feed_title: 'Feed 1',
                        feed_url: 'https://example.com/rss',
                        feed_icon_url: null,
                      },
                      {
                        id: 'art-above',
                        feed_id: 'f1',
                        title: 'Crowd Approved',
                        url: 'https://example.com/above',
                        author: null,
                        summary: 's',
                        thumbnail_url: null,
                        published_at: now - 3_600_000,
                        feed_title: 'Feed 1',
                        feed_url: 'https://example.com/rss',
                        feed_icon_url: null,
                      },
                    ],
                  };
                }
                return { results: [] };
              },
            };
          },
        };
      },
    } as unknown as D1Database;

    const analyticsDb = {
      prepare(sql: string) {
        return {
          bind: () => ({
            all: async () => {
              if (sql.includes('FROM article_engagement_daily')) {
                return {
                  results: [
                    {
                      article_id: 'art-below',
                      feed_id: 'f1',
                      opens: 20,
                      outbound_clicks: 5,
                      stars: 2,
                      read_laters: 0,
                      extractions: 0,
                      total_read_ms: 120_000,
                      last_event_at: now,
                    },
                    {
                      article_id: 'art-above',
                      feed_id: 'f1',
                      opens: 20,
                      outbound_clicks: 5,
                      stars: 2,
                      read_laters: 0,
                      extractions: 0,
                      total_read_ms: 120_000,
                      last_event_at: now,
                    },
                  ],
                };
              }
              if (sql.includes('FROM article_reader_engagement')) {
                return {
                  results: [
                    { article_id: 'art-below', unique_readers: MIN_POPULAR_UNIQUE_READERS - 1 },
                    { article_id: 'art-above', unique_readers: MIN_POPULAR_UNIQUE_READERS },
                  ],
                };
              }
              return { results: [] };
            },
          }),
        };
      },
    } as unknown as D1Database;

    const env = {
      DB: mainDb,
      ANALYTICS_DB: analyticsDb,
      OPS_DB: {} as D1Database,
      CONTENT_BUCKET: {} as R2Bucket,
      CACHE_KV: undefined as unknown as KVNamespace,
    } as Env;

    const popularRes = await discoverRoutes.request(
      '/popular?window=7d',
      { headers: { Cookie: 'wellspring_session=s1' } },
      env
    );
    expect(popularRes.status).toBe(200);
    const popularData = (await popularRes.json()) as { articles: Array<{ articleId: string }> };
    expect(popularData.articles.map((a) => a.articleId)).toEqual(['art-above']);

    // Verify /suggestions applies HAVING COUNT(DISTINCT s.user_id) >= MIN_SUGGESTION_SUBSCRIBERS in SQL
    const sugRes = await discoverRoutes.request(
      '/suggestions',
      { headers: { Cookie: 'wellspring_session=s1' } },
      env
    );
    expect(sugRes.status).toBe(200);
    const candidateQuery = mainSqlCalls.find((c) => c.sql.includes('overlap_readers'));
    expect(candidateQuery?.sql).toContain('HAVING COUNT(DISTINCT s.user_id) >= ?');
    expect(candidateQuery?.args[candidateQuery.args.length - 1]).toBe(MIN_SUGGESTION_SUBSCRIBERS);
  });
});
