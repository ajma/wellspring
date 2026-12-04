import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_DISCOVERY_CANDIDATES,
  assertSafeFeedUrl,
  readTextWithLimit,
  refreshFeedById,
  refreshStaleFeedsForCron,
  resolveAndFetchFeed,
  runWithConcurrency,
  wakeUserFeeds,
} from '../src/worker/feeds-service';
import { feedRoutes } from '../src/worker/routes/feeds';
import { sha256Hex } from '../src/worker/auth';
import { DEFAULT_PREFERENCES, PLAN_LIMITS, type PlanTier } from '../src/shared/types';
import type { Env } from '../src/worker/env';

const VALID_RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
  <title>Safe Feed</title>
  <link>https://example.com</link>
  <item>
    <guid>item-1</guid>
    <title>Hello</title>
    <link>https://example.com/1</link>
    <pubDate>Sun, 29 Nov 2026 12:00:00 GMT</pubDate>
  </item>
</channel></rss>`;

/**
 * Stateful in-memory D1 mock supporting atomic conditional UPDATE claims,
 * session auth, subscriptions, feeds, and sidebar snapshot queries for
 * true end-to-end Hono route testing without needing workerd.
 */
interface StatefulFeed {
  id: string;
  url: string;
  site_url: string | null;
  title: string;
  description: string | null;
  icon_url: string | null;
  etag: string | null;
  last_modified: string | null;
  last_fetched_at: number | null;
  last_error: string | null;
  consecutive_unchanged: number;
  consecutive_errors: number;
  last_article_at: number | null;
  next_fetch_at: number | null;
}

function createStatefulMockDb(opts: {
  userId?: string;
  plan?: PlanTier;
  sessionTokenHash?: string;
  feeds: StatefulFeed[];
  subscribedFeedIds: string[];
}) {
  const userId = opts.userId ?? 'u-1';
  const plan = opts.plan ?? 'free';
  const sessionTokenHash = opts.sessionTokenHash ?? 'session-hash';
  const feedsById = new Map<string, StatefulFeed>(opts.feeds.map((f) => [f.id, { ...f }]));
  const subs = new Set<string>(opts.subscribedFeedIds);
  const sqlLog: string[] = [];

  const db = {
    prepare(sql: string) {
      let binds: unknown[] = [];
      const stmt = {
        bind(...args: unknown[]) {
          binds = args;
          return stmt;
        },
        async first<T>(): Promise<T | null> {
          sqlLog.push(sql);

          // Session lookup
          if (sql.includes('FROM sessions s') && sql.includes('JOIN users u')) {
            const [hash] = binds as [string, number];
            if (hash !== sessionTokenHash) return null;
            return {
              session_id: sessionTokenHash,
              expires_at: Date.now() + 3600_000,
              id: userId,
              email: 'reader@example.com',
              username: 'Reader',
              is_admin: 0,
              plan,
              plan_status: 'active',
              plan_expires_at: null,
              preferences_json: JSON.stringify(DEFAULT_PREFERENCES),
              last_active_at: Date.now(),
              created_at: Date.now() - 86_400_000,
            } as unknown as T;
          }

          // Subscription check by user_id & feed_id
          if (sql.includes('SELECT id FROM subscriptions WHERE user_id = ? AND feed_id = ?')) {
            const [uId, fId] = binds as [string, string];
            return uId === userId && subs.has(fId) ? ({ id: `sub-${fId}` } as unknown as T) : null;
          }

          // Subscription count for plan cap
          if (sql.includes('SELECT COUNT(*) AS cnt FROM subscriptions WHERE user_id = ?')) {
            return { cnt: subs.size } as unknown as T;
          }

          // Feed lookup by url
          if (sql.includes('FROM feeds WHERE url = ?')) {
            const [url] = binds as [string];
            const found = [...feedsById.values()].find((f) => f.url === url) ?? null;
            return found as unknown as T | null;
          }

          // Feed lookup by id (with subscriber aggregation)
          if (sql.includes('FROM feeds f') && sql.includes('WHERE f.id = ?')) {
            const [feedId] = binds as [string];
            const feed = feedsById.get(feedId);
            if (!feed) return null;
            const tierRank = plan === 'pro' ? 3 : plan === 'plus' ? 2 : 1;
            return {
              ...feed,
              max_tier_rank: tierRank,
              max_subscriber_active_at: Date.now(),
            } as unknown as T;
          }

          // Unfetched count
          if (sql.includes('f.last_fetched_at IS NULL')) {
            let cnt = 0;
            for (const fId of subs) {
              if (feedsById.get(fId)?.last_fetched_at === null) cnt++;
            }
            return { cnt } as unknown as T;
          }

          // Sidebar saved counts / today count
          if (sql.includes('starred_count')) {
            return { starred_count: 0, read_later_count: 0 } as unknown as T;
          }
          if (sql.includes('today_count')) {
            return { today_count: 0 } as unknown as T;
          }

          return null;
        },

        async all<T>(): Promise<{ results: T[] }> {
          sqlLog.push(sql);

          // refresh-all candidate query
          if (sql.includes('SELECT s.feed_id') && sql.includes('FROM subscriptions s')) {
            const staleBefore = binds.length >= 2 ? Number(binds[binds.length - 1]) : null;
            const results: Array<{ feed_id: string; last_fetched_at: number }> = [];
            for (const fId of subs) {
              const f = feedsById.get(fId);
              if (!f) continue;
              if (sql.includes('f.last_fetched_at IS NULL') && !sql.includes('f.last_fetched_at <=')) {
                if (f.last_fetched_at === null) {
                  results.push({ feed_id: f.id, last_fetched_at: 0 });
                }
              } else if (f.last_fetched_at === null || (staleBefore !== null && f.last_fetched_at <= staleBefore)) {
                results.push({ feed_id: f.id, last_fetched_at: f.last_fetched_at ?? 0 });
              }
            }
            results.sort((a, b) => a.last_fetched_at - b.last_fetched_at);
            return { results: results.map((r) => ({ feed_id: r.feed_id })) as unknown as T[] };
          }

          // Sidebar subscriptions
          if (sql.includes('s.always_extract') && sql.includes('FROM subscriptions s')) {
            const rows = [...subs]
              .map((fId) => feedsById.get(fId))
              .filter((f): f is StatefulFeed => Boolean(f))
              .map((f) => ({
                id: `sub-${f.id}`,
                feed_id: f.id,
                folder_id: null,
                custom_title: null,
                view_mode: null,
                sort_order: 0,
                always_extract: 0,
                feed_title: f.title,
                url: f.url,
                site_url: f.site_url,
                description: f.description,
                icon_url: f.icon_url,
                last_fetched_at: f.last_fetched_at,
                last_error: f.last_error,
              }));
            return { results: rows as unknown as T[] };
          }

          // Cron due feeds
          if (sql.includes('ORDER BY f.has_active_sub DESC')) {
            const limit = Number(binds[binds.length - 1]);
            const results = [...feedsById.values()]
              .slice(0, limit)
              .map((f) => ({ id: f.id }));
            return { results: results as unknown as T[] };
          }

          return { results: [] };
        },

        async run() {
          sqlLog.push(sql);

          // Atomic stampede claim
          if (sql.includes('WHERE id = ? AND (last_fetched_at IS NULL OR last_fetched_at <= ?)')) {
            const [newTs, feedId, staleBefore] = binds as [number, string, number];
            const feed = feedsById.get(feedId);
            if (!feed) return { success: true, meta: { changes: 0 } };
            if (feed.last_fetched_at === null || feed.last_fetched_at <= staleBefore) {
              feed.last_fetched_at = newTs;
              return { success: true, meta: { changes: 1 } };
            }
            return { success: true, meta: { changes: 0 } };
          }

          // 304 update
          if (sql.includes('SET last_fetched_at = ?, last_error = NULL') && sql.includes('consecutive_unchanged = ?')) {
            const [fetchedAt, unchanged, nextFetchAt, feedId] = binds as [number, number, number, string];
            const feed = feedsById.get(feedId);
            if (feed) {
              feed.last_fetched_at = fetchedAt;
              feed.last_error = null;
              feed.consecutive_unchanged = unchanged;
              feed.consecutive_errors = 0;
              feed.next_fetch_at = nextFetchAt;
            }
            return { success: true, meta: { changes: 1 } };
          }

          // Error update
          if (sql.includes('SET last_fetched_at = ?, last_error = ?, consecutive_errors = ?')) {
            const [fetchedAt, errMsg, errCount, nextFetchAt, feedId] = binds as [number, string, number, number, string];
            const feed = feedsById.get(feedId);
            if (feed) {
              feed.last_fetched_at = fetchedAt;
              feed.last_error = errMsg;
              feed.consecutive_errors = errCount;
              feed.next_fetch_at = nextFetchAt;
            }
            return { success: true, meta: { changes: 1 } };
          }

          // Subscription insert
          if (sql.includes('INSERT INTO subscriptions')) {
            const [, , feedId] = binds as [string, string, string];
            subs.add(feedId);
            return { success: true, meta: { changes: 1 } };
          }

          return { success: true, meta: { changes: 1 } };
        },
      };
      return stmt;
    },
    async batch() {
      return [];
    },
  } as unknown as D1Database;

  return { db, feedsById, subs, sqlLog };
}

describe('SSRF & protocol protection (assertSafeFeedUrl)', () => {
  it('blocks loopback, RFC1918, CGNAT, link-local, cloud metadata, IPv6 private, and non-HTTP schemes', () => {
    const blockedUrls = [
      'http://127.0.0.1/rss.xml',
      'http://127.0.1.1:8080/feed',
      'http://localhost/feed',
      'http://localhost:5173/api/admin/overview',
      'http://api.localhost/feed',
      'http://169.254.169.254/latest/meta-data/',
      'http://metadata.google.internal/computeMetadata/v1/',
      'http://metadata/feed',
      'http://10.0.0.1/internal.xml',
      'http://172.16.0.1/internal.xml',
      'http://172.31.255.254/internal.xml',
      'http://192.168.1.1/admin',
      'http://100.64.0.1/cgnat',
      'http://0.0.0.0/feed',
      'http://2130706433/feed', // decimal 127.0.0.1
      'http://[::1]/feed',
      'http://[::]/feed',
      'http://[::ffff:127.0.0.1]/feed',
      'http://[::ffff:169.254.169.254]/latest/meta-data/',
      'http://[fd12:3456:789a::1]/feed',
      'http://[fe80::1]/feed',
      'http://printer.local/rss',
      'http://service.internal/rss',
      'file:///etc/passwd',
      'ftp://example.com/feed.xml',
      'javascript:alert(1)',
      'data:text/xml,<rss/>',
      '',
    ];

    for (const url of blockedUrls) {
      expect(() => assertSafeFeedUrl(url, true), `Expected ${url} to be blocked`).toThrow();
    }
  });

  it('allows valid public http and https feed URLs', () => {
    expect(assertSafeFeedUrl('https://techcrunch.com/feed/')).toBe('https://techcrunch.com/feed/');
    expect(assertSafeFeedUrl('http://example.org/rss.xml')).toBe('http://example.org/rss.xml');
    expect(assertSafeFeedUrl('example.com/feed', true)).toBe('https://example.com/feed');
    // Public IP outside RFC1918/CGNAT/link-local
    expect(assertSafeFeedUrl('https://172.32.0.1/feed.xml')).toBe('https://172.32.0.1/feed.xml');
  });

  it('blocks post-redirect SSRF when a public feed redirects to cloud metadata', async () => {
    const now = 1_750_000_000_000;
    const { db } = createStatefulMockDb({
      feeds: [
        {
          id: 'f-ssrf',
          url: 'https://evil.example.com/redirect',
          site_url: null,
          title: 'Redirect Trap',
          description: null,
          icon_url: null,
          etag: null,
          last_modified: null,
          last_fetched_at: null,
          last_error: null,
          consecutive_unchanged: 0,
          consecutive_errors: 0,
          last_article_at: null,
          next_fetch_at: null,
        },
      ],
      subscribedFeedIds: ['f-ssrf'],
    });

    const redirectedRes = new Response(VALID_RSS, { status: 200 });
    Object.defineProperty(redirectedRes, 'url', {
      value: 'http://169.254.169.254/latest/meta-data/',
    });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(redirectedRes);

    const res = await refreshFeedById(db, 'f-ssrf', { force: false, now });
    expect(res.error).toMatch(/Private or internal/i);
    expect(res.newArticlesCount).toBe(0);
  });
});

describe('response size bomb & discovery amplification guards', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects responses whose Content-Length exceeds maxBytes immediately', async () => {
    const res = new Response('small', {
      status: 200,
      headers: { 'content-length': String(10 * 1024 * 1024) },
    });
    await expect(readTextWithLimit(res, 1024)).rejects.toThrow(/exceeds maximum/i);
  });

  it('aborts streamed chunked responses that exceed maxBytes without Content-Length', async () => {
    let chunksPulled = 0;
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunksPulled++;
        controller.enqueue(new Uint8Array(600).fill(65)); // 600 bytes per chunk
      },
      cancel() {
        cancelled = true;
      },
    });
    const res = new Response(stream, { status: 200 });

    await expect(readTextWithLimit(res, 1024)).rejects.toThrow(/exceeds maximum/i);
    expect(cancelled).toBe(true);
    expect(chunksPulled).toBeLessThanOrEqual(3);
  });

  it('caps HTML feed auto-discovery fan-out at MAX_DISCOVERY_CANDIDATES and skips private links', async () => {
    const links = [
      // Private links should never be fetched at all
      '<link rel="alternate" type="application/rss+xml" href="http://127.0.0.1/secret.xml">',
      '<link rel="alternate" type="application/rss+xml" href="http://169.254.169.254/meta.xml">',
      // 20 public links — only the first MAX_DISCOVERY_CANDIDATES total discovered links should be considered
      ...Array.from(
        { length: 20 },
        (_, i) => `<link rel="alternate" type="application/rss+xml" href="https://victim.example.com/feed-${i}.xml">`
      ),
    ].join('\n');
    const html = `<!doctype html><html><head>${links}</head><body>hello</body></html>`;

    const fetchedUrls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      fetchedUrls.push(url);
      if (url === 'https://attacker.example.com/') {
        return new Response(html, {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        });
      }
      return new Response('Not found', { status: 404 });
    });

    await expect(resolveAndFetchFeed('https://attacker.example.com/')).rejects.toThrow(/No RSS or Atom feed/i);

    // 1 initial HTML request + at most MAX_DISCOVERY_CANDIDATES candidate attempts
    expect(fetchedUrls.length).toBeLessThanOrEqual(1 + MAX_DISCOVERY_CANDIDATES);
    // Private/loopback candidates must NEVER have been fetched
    expect(fetchedUrls.some((u) => u.includes('127.0.0.1') || u.includes('169.254.169.254'))).toBe(false);
  });
});

describe('concurrency cap & thundering-herd stampede protection', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('never exceeds concurrency limit in runWithConcurrency and preserves output order', async () => {
    let active = 0;
    let peak = 0;
    const items = Array.from({ length: 30 }, (_, i) => i);

    const results = await runWithConcurrency(items, 6, async (n) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 2));
      active--;
      return n * 2;
    });

    expect(peak).toBeLessThanOrEqual(6);
    expect(results).toEqual(items.map((n) => n * 2));
  });

  it('allows only 1 upstream fetch when 20 callers stampede the same stale feed concurrently', async () => {
    const now = 1_750_000_000_000;
    const { db } = createStatefulMockDb({
      feeds: [
        {
          id: 'f-hot',
          url: 'https://techcrunch.com/feed/',
          site_url: 'https://techcrunch.com',
          title: 'TechCrunch',
          description: null,
          icon_url: null,
          etag: '"tc-v1"',
          last_modified: 'Sat, 28 Nov 2026 22:00:00 GMT',
          last_fetched_at: now - 60 * 60 * 1000, // 1h ago (stale)
          last_error: null,
          consecutive_unchanged: 0,
          consecutive_errors: 0,
          last_article_at: now - 2 * 60 * 60 * 1000,
          next_fetch_at: now - 1000,
        },
      ],
      subscribedFeedIds: ['f-hot'],
    });

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 10));
      return new Response(null, { status: 304 });
    });

    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        refreshFeedById(db, 'f-hot', {
          force: false,
          minCooldownMs: PLAN_LIMITS.free.cronPollIntervalMs,
          now,
        })
      )
    );

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const winners = results.filter((r) => !r.skippedFresh);
    const skipped = results.filter((r) => r.skippedFresh);
    expect(winners).toHaveLength(1);
    expect(skipped).toHaveLength(19);
  });
});

describe('HTTP route anti-DDoS invariants (/api/feeds/*)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function makeAuthEnv(
    plan: PlanTier,
    feeds: StatefulFeed[],
    subscribedFeedIds: string[]
  ): Promise<{ env: Env; cookie: string; feedsById: Map<string, StatefulFeed> }> {
    const rawToken = 'test-session-token-123';
    const tokenHash = await sha256Hex(rawToken);
    const { db, feedsById } = createStatefulMockDb({
      plan,
      sessionTokenHash: tokenHash,
      feeds,
      subscribedFeedIds,
    });
    return {
      env: {
        DB: db,
        ANALYTICS_DB: db,
        OPS_DB: db,
        CONTENT_BUCKET: undefined as unknown as R2Bucket,
        CACHE_KV: undefined as unknown as KVNamespace,
      },
      cookie: `wellspring_session=${rawToken}`,
      feedsById,
    };
  }

  it('stops rapid spam on POST /feeds/:id/refresh after 1 conditional fetch', async () => {
    const staleAt = Date.now() - 45 * 60 * 1000;
    const { env, cookie } = await makeAuthEnv(
      'free',
      [
        {
          id: 'feed-tc',
          url: 'https://techcrunch.com/feed/',
          site_url: 'https://techcrunch.com',
          title: 'TechCrunch',
          description: null,
          icon_url: null,
          etag: '"v100"',
          last_modified: 'Sun, 29 Nov 2026 00:00:00 GMT',
          last_fetched_at: staleAt,
          last_error: null,
          consecutive_unchanged: 0,
          consecutive_errors: 0,
          last_article_at: staleAt,
          next_fetch_at: staleAt,
        },
      ],
      ['feed-tc']
    );

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 304 }));

    // Hammer the endpoint 5 times in a row
    const responses = [];
    for (let i = 0; i < 5; i++) {
      const res = await feedRoutes.fetch(
        new Request('https://wellspring.test/feeds/feed-tc/refresh', {
          method: 'POST',
          headers: { Cookie: cookie },
        }),
        env
      );
      expect(res.status).toBe(200);
      responses.push((await res.json()) as { result: { skippedFresh?: boolean; notModified?: boolean } });
    }

    // Only 1 upstream fetch fired, and it MUST send conditional ETag/Last-Modified headers
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const init = fetchSpy.mock.calls[0][1] as RequestInit;
    const headers = init.headers as Record<string, string>;
    expect(headers['If-None-Match']).toBe('"v100"');
    expect(headers['If-Modified-Since']).toBe('Sun, 29 Nov 2026 00:00:00 GMT');

    expect(responses[0].result.notModified).toBe(true);
    for (let i = 1; i < 5; i++) {
      expect(responses[i].result.skippedFresh).toBe(true);
    }
  });

  it('rejects unsubscribed feed refresh with 404 and zero upstream fetches', async () => {
    const { env, cookie } = await makeAuthEnv('free', [], []);
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const res = await feedRoutes.fetch(
      new Request('https://wellspring.test/feeds/not-mine/refresh', {
        method: 'POST',
        headers: { Cookie: cookie },
      }),
      env
    );

    expect(res.status).toBe(404);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('clamps POST /feeds/refresh-all batchSize to <= 20 and enforces plan cooldown on repeat calls', async () => {
    const staleAt = Date.now() - 60 * 60 * 1000;
    const feeds: StatefulFeed[] = Array.from({ length: 30 }, (_, i) => ({
      id: `feed-${i}`,
      url: `https://site-${i}.example.com/rss.xml`,
      site_url: `https://site-${i}.example.com`,
      title: `Site ${i}`,
      description: null,
      icon_url: null,
      etag: `"e-${i}"`,
      last_modified: null,
      last_fetched_at: staleAt,
      last_error: null,
      consecutive_unchanged: 0,
      consecutive_errors: 0,
      last_article_at: staleAt,
      next_fetch_at: staleAt,
    }));

    const { env, cookie } = await makeAuthEnv(
      'free',
      feeds,
      feeds.map((f) => f.id)
    );

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 304 }));

    // Attacker requests absurd batchSize=99999
    const first = await feedRoutes.fetch(
      new Request('https://wellspring.test/feeds/refresh-all', {
        method: 'POST',
        headers: { Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ batchSize: 99999 }),
      }),
      env
    );
    expect(first.status).toBe(200);
    const firstJson = (await first.json()) as { refreshedCount: number; remainingInScope: number; cooldownMs: number };
    expect(firstJson.refreshedCount).toBe(20);
    expect(firstJson.remainingInScope).toBe(10);
    expect(firstJson.cooldownMs).toBe(PLAN_LIMITS.free.cronPollIntervalMs);
    expect(fetchSpy).toHaveBeenCalledTimes(20);

    // Second call drains the remaining 10
    const second = await feedRoutes.fetch(
      new Request('https://wellspring.test/feeds/refresh-all', {
        method: 'POST',
        headers: { Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ batchSize: 99999 }),
      }),
      env
    );
    expect(second.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(30);

    // Third call immediately afterward fires ZERO upstream fetches because all 30 are within Free's 30m cooldown
    const third = await feedRoutes.fetch(
      new Request('https://wellspring.test/feeds/refresh-all', {
        method: 'POST',
        headers: { Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ batchSize: 20 }),
      }),
      env
    );
    expect(third.status).toBe(200);
    const thirdJson = (await third.json()) as { refreshedCount: number; remainingInScope: number };
    expect(thirdJson.refreshedCount).toBe(0);
    expect(thirdJson.remainingInScope).toBe(0);
    expect(fetchSpy).toHaveBeenCalledTimes(30);
  });

  it('prevents re-subscribe fetch amplification and blocks SSRF URLs on POST /feeds/subscribe', async () => {
    const freshAt = Date.now() - 2 * 60 * 1000; // 2m ago (within 30m Free cooldown)
    const { env, cookie } = await makeAuthEnv(
      'free',
      [
        {
          id: 'feed-cached',
          url: 'https://techcrunch.com/feed/',
          site_url: 'https://techcrunch.com',
          title: 'TechCrunch',
          description: null,
          icon_url: null,
          etag: '"v1"',
          last_modified: null,
          last_fetched_at: freshAt,
          last_error: null,
          consecutive_unchanged: 0,
          consecutive_errors: 0,
          last_article_at: freshAt,
          next_fetch_at: freshAt + 30 * 60 * 1000,
        },
      ],
      ['feed-cached']
    );

    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    // Re-subscribing to a fresh feed must reuse D1 and make ZERO outbound fetches
    const cachedRes = await feedRoutes.fetch(
      new Request('https://wellspring.test/feeds/subscribe', {
        method: 'POST',
        headers: { Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: 'https://techcrunch.com/feed/' }),
      }),
      env
    );
    expect(cachedRes.status).toBe(201);
    expect(fetchSpy).not.toHaveBeenCalled();

    // Subscribing to cloud metadata IP must return 400 and make ZERO outbound fetches
    const ssrfRes = await feedRoutes.fetch(
      new Request('https://wellspring.test/feeds/subscribe', {
        method: 'POST',
        headers: { Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: 'http://169.254.169.254/latest/meta-data/' }),
      }),
      env
    );
    expect(ssrfRes.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('Cron batch limits & dormant wake-up safety', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('caps Cron polling to batchSize and never wakes errored feeds on user return', async () => {
    const staleAt = Date.now() - 2 * 60 * 60 * 1000;
    const feeds: StatefulFeed[] = Array.from({ length: 40 }, (_, i) => ({
      id: `cron-${i}`,
      url: `https://cron-${i}.example.com/rss.xml`,
      site_url: null,
      title: `Cron ${i}`,
      description: null,
      icon_url: null,
      etag: null,
      last_modified: null,
      last_fetched_at: staleAt,
      last_error: null,
      consecutive_unchanged: 0,
      consecutive_errors: 0,
      last_article_at: staleAt,
      next_fetch_at: staleAt,
    }));

    const { db, sqlLog } = createStatefulMockDb({
      feeds,
      subscribedFeedIds: feeds.map((f) => f.id),
    });

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 304 }));

    await refreshStaleFeedsForCron(db, 10);
    expect(fetchSpy).toHaveBeenCalledTimes(10);

    await wakeUserFeeds(db, 'u-1', PLAN_LIMITS.free.cronPollIntervalMs, Date.now());
    const wakeQuery = sqlLog.find((s) => s.includes('SET next_fetch_at = CASE'));
    expect(wakeQuery).toBeDefined();
    expect(wakeQuery).toContain('consecutive_errors = 0');
  });
});
