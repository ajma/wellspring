import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ACTIVE_FEED_MAX_BACKOFF_MS,
  DORMANT_FEED_INTERVAL_MS,
  ERROR_BASE_BACKOFF_MS,
  ERROR_MAX_BACKOFF_MS,
  MEDIUM_FEED_MAX_BACKOFF_MS,
  QUIET_FEED_MAX_BACKOFF_MS,
  computeNextFeedPoll,
  refreshFeedById,
} from '../src/worker/feeds-service';
import { PLAN_LIMITS } from '../src/shared/plans';

interface MockFeedRow {
  id: string;
  url: string;
  title: string;
  etag: string | null;
  last_modified: string | null;
  last_fetched_at: number | null;
  consecutive_unchanged?: number;
  consecutive_errors?: number;
  last_article_at?: number | null;
  max_tier_rank?: number | null;
  max_subscriber_active_at?: number | null;
}

function createMockDb(feed: MockFeedRow | null, claimChanges = 1) {
  const runCalls: Array<{ sql: string; binds: unknown[] }> = [];

  const db = {
    prepare(sql: string) {
      let bound: unknown[] = [];
      return {
        bind(...args: unknown[]) {
          bound = args;
          return this;
        },
        async first<T>() {
          return feed as unknown as T;
        },
        async run() {
          runCalls.push({ sql, binds: bound });
          const isClaim = sql.includes('WHERE id = ? AND (last_fetched_at IS NULL OR last_fetched_at <= ?)');
          return {
            success: true,
            meta: { changes: isClaim ? claimChanges : 1 },
          };
        },
        async all() {
          return { results: [] };
        },
      };
    },
    async batch() {
      return [];
    },
  } as unknown as D1Database;

  return { db, runCalls };
}

describe('refreshFeedById stale cooldown & conditional fetch', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('skips upstream fetch and D1 writes when feed is within cooldown', async () => {
    const now = 1_750_000_000_000;
    const fourMinAgo = now - 4 * 60 * 1000;
    const { db, runCalls } = createMockDb({
      id: 'feed-1',
      url: 'https://example.com/rss.xml',
      title: 'Example Feed',
      etag: '"v1"',
      last_modified: 'Sun, 29 Nov 2026 00:00:00 GMT',
      last_fetched_at: fourMinAgo,
    });
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const res = await refreshFeedById(db, 'feed-1', {
      force: false,
      minCooldownMs: PLAN_LIMITS.free.cronPollIntervalMs, // 30m
      now,
    });

    expect(res.skippedFresh).toBe(true);
    expect(res.newArticlesCount).toBe(0);
    expect(res.lastFetchedAt).toBe(fourMinAgo);
    expect(res.nextRefreshAt).toBe(fourMinAgo + PLAN_LIMITS.free.cronPollIntervalMs);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(runCalls).toHaveLength(0);
  });

  it('aborts upstream fetch when concurrent claim finds feed already claimed', async () => {
    const now = 1_750_000_000_000;
    const oneHourAgo = now - 60 * 60 * 1000;
    const { db, runCalls } = createMockDb(
      {
        id: 'feed-1',
        url: 'https://example.com/rss.xml',
        title: 'Example Feed',
        etag: '"v1"',
        last_modified: null,
        last_fetched_at: oneHourAgo,
      },
      0 // another worker already claimed it
    );
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const res = await refreshFeedById(db, 'feed-1', {
      force: false,
      minCooldownMs: PLAN_LIMITS.plus.cronPollIntervalMs, // 15m
      now,
    });

    expect(res.skippedFresh).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(runCalls).toHaveLength(1);
  });

  it('sends ETag and Last-Modified headers when feed is stale and handles 304', async () => {
    const now = 1_750_000_000_000;
    const fortyMinAgo = now - 40 * 60 * 1000;
    const { db } = createMockDb({
      id: 'feed-1',
      url: 'https://example.com/rss.xml',
      title: 'Example Feed',
      etag: '"v42"',
      last_modified: 'Sat, 28 Nov 2026 22:00:00 GMT',
      last_fetched_at: fortyMinAgo,
    });

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 304 }));

    const res = await refreshFeedById(db, 'feed-1', {
      force: false,
      minCooldownMs: PLAN_LIMITS.free.cronPollIntervalMs, // 30m
      now,
    });

    expect(res.skippedFresh).toBeUndefined();
    expect(res.notModified).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const init = fetchSpy.mock.calls[0][1] as RequestInit;
    const headers = init.headers as Record<string, string>;
    expect(headers['If-None-Match']).toBe('"v42"');
    expect(headers['If-Modified-Since']).toBe('Sat, 28 Nov 2026 22:00:00 GMT');
  });

  it('fetches immediately when feed has never been fetched (last_fetched_at is null)', async () => {
    const now = 1_750_000_000_000;
    const { db } = createMockDb({
      id: 'feed-new',
      url: 'https://example.com/new.xml',
      title: 'Brand New Feed',
      etag: null,
      last_modified: null,
      last_fetched_at: null,
    });

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 304 }));

    const res = await refreshFeedById(db, 'feed-new', {
      force: false,
      minCooldownMs: PLAN_LIMITS.free.cronPollIntervalMs,
      now,
    });

    expect(res.skippedFresh).toBeUndefined();
    expect(res.notModified).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('allows admin force=true to bypass cooldown and conditional headers', async () => {
    const now = 1_750_000_000_000;
    const tenSecondsAgo = now - 10_000;
    const { db } = createMockDb({
      id: 'feed-1',
      url: 'https://example.com/rss.xml',
      title: 'Example Feed',
      etag: '"v42"',
      last_modified: 'Sat, 28 Nov 2026 22:00:00 GMT',
      last_fetched_at: tenSecondsAgo,
    });

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 304 }));

    const res = await refreshFeedById(db, 'feed-1', true);

    expect(res.notModified).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const init = fetchSpy.mock.calls[0][1] as RequestInit;
    const headers = init.headers as Record<string, string>;
    expect(headers['If-None-Match']).toBeUndefined();
    expect(headers['If-Modified-Since']).toBeUndefined();
  });

  it('persists incremented consecutive_unchanged and next_fetch_at on 304 Not Modified', async () => {
    const now = 1_750_000_000_000;
    const { db, runCalls } = createMockDb({
      id: 'feed-quiet',
      url: 'https://quiet.example.com/rss.xml',
      title: 'Quiet Blog',
      etag: '"v1"',
      last_modified: null,
      last_fetched_at: now - 3 * 60 * 60 * 1000,
      consecutive_unchanged: 2,
      consecutive_errors: 0,
      last_article_at: now - 20 * 24 * 60 * 60 * 1000, // 20 days ago -> quiet 24h cap
      max_tier_rank: 2, // Plus = 15m base
      max_subscriber_active_at: now - 60_000,
    });

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 304 }));

    const res = await refreshFeedById(db, 'feed-quiet', { force: false, now });

    expect(res.notModified).toBe(true);
    // consecutiveUnchanged becomes 3 -> 15m * 2^3 = 120m (2h)
    expect(res.nextRefreshAt).toBe(now + 15 * 60 * 1000 * 8);
    const updateCall = runCalls.find((c) => c.sql.includes('consecutive_unchanged'));
    expect(updateCall).toBeDefined();
    expect(updateCall?.binds[1]).toBe(3);
    expect(updateCall?.binds[2]).toBe(now + 2 * 60 * 60 * 1000);
  });

  it('backs off exponentially on fetch errors and increments consecutive_errors', async () => {
    const now = 1_750_000_000_000;
    const { db, runCalls } = createMockDb({
      id: 'feed-err',
      url: 'https://broken.example.com/rss.xml',
      title: 'Broken Feed',
      etag: null,
      last_modified: null,
      last_fetched_at: now - 5 * 60 * 60 * 1000,
      consecutive_unchanged: 0,
      consecutive_errors: 2,
      last_article_at: null,
      max_tier_rank: 2,
      max_subscriber_active_at: now - 60_000,
    });

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('Server Error', { status: 500 }));

    const res = await refreshFeedById(db, 'feed-err', { force: false, now });

    expect(res.error).toBe('HTTP 500');
    // 3rd consecutive error -> 1h * 2^(3-1) = 4h
    expect(res.nextRefreshAt).toBe(now + 4 * 60 * 60 * 1000);
    const updateCall = runCalls.find((c) => c.sql.includes('consecutive_errors = ?'));
    expect(updateCall?.binds[2]).toBe(3);
    expect(updateCall?.binds[3]).toBe(now + 4 * 60 * 60 * 1000);
  });
});

describe('computeNextFeedPoll adaptive exponential backoff', () => {
  const now = 1_750_000_000_000;
  const plusBase = PLAN_LIMITS.plus.cronPollIntervalMs; // 15m

  it('snaps back immediately to base interval when new articles arrive', () => {
    const plan = computeNextFeedPoll({
      baseIntervalMs: plusBase,
      hasActiveSubscriber: true,
      outcome: 'new_articles',
      consecutiveUnchanged: 6,
      consecutiveErrors: 2,
      lastArticleAt: now - 10 * 24 * 60 * 60 * 1000,
      now,
    });
    expect(plan.consecutiveUnchanged).toBe(0);
    expect(plan.consecutiveErrors).toBe(0);
    expect(plan.intervalMs).toBe(plusBase);
    expect(plan.nextFetchAt).toBe(now + plusBase);
  });

  it('caps active news sites (posted within 48h) at 2h during overnight lulls', () => {
    const plan = computeNextFeedPoll({
      baseIntervalMs: plusBase,
      hasActiveSubscriber: true,
      outcome: 'unchanged',
      consecutiveUnchanged: 5, // 15m * 2^6 = 16h raw -> capped at 2h
      consecutiveErrors: 0,
      lastArticleAt: now - 6 * 60 * 60 * 1000, // 6h ago
      now,
    });
    expect(plan.consecutiveUnchanged).toBe(6);
    expect(plan.intervalMs).toBe(ACTIVE_FEED_MAX_BACKOFF_MS);
  });

  it('caps medium-frequency blogs (quiet 2-14d) at 12h', () => {
    const plan = computeNextFeedPoll({
      baseIntervalMs: plusBase,
      hasActiveSubscriber: true,
      outcome: 'unchanged',
      consecutiveUnchanged: 6,
      consecutiveErrors: 0,
      lastArticleAt: now - 5 * 24 * 60 * 60 * 1000, // 5 days ago
      now,
    });
    expect(plan.intervalMs).toBe(MEDIUM_FEED_MAX_BACKOFF_MS);
  });

  it('caps quiet blogs (silent >14d) at 24h', () => {
    const plan = computeNextFeedPoll({
      baseIntervalMs: plusBase,
      hasActiveSubscriber: true,
      outcome: 'unchanged',
      consecutiveUnchanged: 7,
      consecutiveErrors: 0,
      lastArticleAt: now - 30 * 24 * 60 * 60 * 1000, // 30 days ago
      now,
    });
    expect(plan.intervalMs).toBe(QUIET_FEED_MAX_BACKOFF_MS);
  });

  it('doubles error backoff from 1h up to 24h cap', () => {
    const first = computeNextFeedPoll({
      baseIntervalMs: plusBase,
      hasActiveSubscriber: true,
      outcome: 'error',
      consecutiveUnchanged: 0,
      consecutiveErrors: 0,
      lastArticleAt: now - 1000,
      now,
    });
    expect(first.intervalMs).toBe(ERROR_BASE_BACKOFF_MS);
    expect(first.consecutiveErrors).toBe(1);

    const sixth = computeNextFeedPoll({
      baseIntervalMs: plusBase,
      hasActiveSubscriber: true,
      outcome: 'error',
      consecutiveUnchanged: 0,
      consecutiveErrors: 5,
      lastArticleAt: now - 1000,
      now,
    });
    expect(sixth.intervalMs).toBe(ERROR_MAX_BACKOFF_MS);
    expect(sixth.consecutiveErrors).toBe(6);
  });

  it('drops feeds with only dormant subscribers to 24h polling', () => {
    const plan = computeNextFeedPoll({
      baseIntervalMs: PLAN_LIMITS.pro.cronPollIntervalMs,
      hasActiveSubscriber: false,
      outcome: 'new_articles',
      consecutiveUnchanged: 0,
      consecutiveErrors: 0,
      lastArticleAt: now,
      now,
    });
    expect(plan.intervalMs).toBe(DORMANT_FEED_INTERVAL_MS);
    expect(plan.nextFetchAt).toBe(now + DORMANT_FEED_INTERVAL_MS);
  });
});
