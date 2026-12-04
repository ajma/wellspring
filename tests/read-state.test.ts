import { describe, expect, it } from 'vitest';
import { DEFAULT_PREFERENCES, MARK_UNREAD_MAX_AGE_MS, canMarkArticleUnread } from '../src/shared/types';
import { sha256Hex } from '../src/worker/auth';
import { articleRoutes } from '../src/worker/routes/articles';
import type { Env } from '../src/worker/env';

describe('canMarkArticleUnread', () => {
  const now = 1_750_000_000_000;

  it('allows marking a read article unread when younger than 30 days', () => {
    expect(
      canMarkArticleUnread({ isRead: true, publishedAt: now - MARK_UNREAD_MAX_AGE_MS + 1_000 }, now)
    ).toBe(true);
  });

  it('blocks marking a read article unread when exactly 30 days old or older', () => {
    expect(
      canMarkArticleUnread({ isRead: true, publishedAt: now - MARK_UNREAD_MAX_AGE_MS }, now)
    ).toBe(false);
    expect(
      canMarkArticleUnread({ isRead: true, publishedAt: now - MARK_UNREAD_MAX_AGE_MS - 86_400_000 }, now)
    ).toBe(false);
  });

  it('still allows toggling an unread article regardless of age', () => {
    expect(
      canMarkArticleUnread({ isRead: false, publishedAt: now - MARK_UNREAD_MAX_AGE_MS * 3 }, now)
    ).toBe(true);
  });
});

async function createArticleRoutesHarness(plan: 'free' | 'plus' | 'pro', olderCount: number) {
  const rawToken = 'reader-session-token';
  const tokenHash = await sha256Hex(rawToken);
  const executedSql: Array<{ sql: string; binds: unknown[] }> = [];

  const db = {
    prepare(sql: string) {
      let binds: unknown[] = [];
      const stmt = {
        bind(...args: unknown[]) {
          binds = args;
          return stmt;
        },
        async first() {
          if (sql.includes('FROM sessions s') && sql.includes('JOIN users u')) {
            return {
              session_id: tokenHash,
              expires_at: Date.now() + 3600_000,
              id: 'u-1',
              email: 'reader@example.com',
              username: 'Reader',
              is_admin: 0,
              plan,
              plan_status: 'active',
              plan_expires_at: null,
              preferences_json: JSON.stringify(DEFAULT_PREFERENCES),
              last_active_at: Date.now(),
              created_at: Date.now() - 86_400_000,
            };
          }
          if (sql.includes('SELECT COUNT(*) AS cnt') && sql.includes('a.published_at <= ?')) {
            executedSql.push({ sql, binds });
            return { cnt: olderCount };
          }
          return null;
        },
        async all() {
          if (sql.includes('SELECT id, marked_all_read_at FROM subscriptions')) {
            return { results: [{ id: 'sub-1', marked_all_read_at: null }] };
          }
          return { results: [] };
        },
        async run() {
          executedSql.push({ sql, binds });
          return { success: true, meta: { changes: 1 } };
        },
        _sql: () => sql,
        _binds: () => binds,
      };
      return stmt;
    },
    async batch(stmts: Array<{ _sql: () => string; _binds: () => unknown[] }>) {
      for (const s of stmts) {
        executedSql.push({ sql: s._sql(), binds: s._binds() });
      }
      return [];
    },
  } as unknown as D1Database;

  const env: Env = {
    DB: db,
    ANALYTICS_DB: db,
    OPS_DB: db,
    CONTENT_BUCKET: undefined as unknown as R2Bucket,
    CACHE_KV: undefined as unknown as KVNamespace,
  };
  const headers = {
    Cookie: `wellspring_session=${rawToken}`,
    'Content-Type': 'application/json',
  };

  return { env, headers, executedSql };
}

describe('older-than-30-days mark-all-read flow', () => {
  it('returns older unread count for paid tiers and 0 when none exist', async () => {
    const cutoffMs = Date.now() - MARK_UNREAD_MAX_AGE_MS;

    const withOld = await createArticleRoutesHarness('pro', 42);
    const res1 = await articleRoutes.fetch(
      new Request(
        `https://wellspring.test/unread-older-count?streamType=feed&streamId=feed-1&olderThanMs=${cutoffMs}`,
        { headers: withOld.headers }
      ),
      withOld.env
    );
    expect(res1.status).toBe(200);
    expect(await res1.json()).toEqual({ count: 42, cutoffMs });

    const withNone = await createArticleRoutesHarness('pro', 0);
    const res2 = await articleRoutes.fetch(
      new Request(
        `https://wellspring.test/unread-older-count?streamType=all&olderThanMs=${cutoffMs}`,
        { headers: withNone.headers }
      ),
      withNone.env
    );
    expect(res2.status).toBe(200);
    expect(await res2.json()).toEqual({ count: 0, cutoffMs });
  });

  it('advances subscription watermark only to olderThanMs when marking older articles read', async () => {
    const cutoffMs = Date.now() - MARK_UNREAD_MAX_AGE_MS;
    const { env, headers, executedSql } = await createArticleRoutesHarness('plus', 15);

    const res = await articleRoutes.fetch(
      new Request('https://wellspring.test/mark-all-read', {
        method: 'POST',
        headers,
        body: JSON.stringify({ streamType: 'feed', streamId: 'feed-1', olderThanMs: cutoffMs }),
      }),
      env
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      ok: boolean;
      undo?: { kind: string; watermarks: Array<{ subscriptionId: string; markedAllReadAt: number | null }> };
    };
    expect(body.ok).toBe(true);
    expect(body.undo?.kind).toBe('watermarks');

    const watermarkUpdate = executedSql.find((q) => q.sql.includes('UPDATE subscriptions'));
    expect(watermarkUpdate).toBeDefined();
    expect(watermarkUpdate?.binds[0]).toBe(cutoffMs);
  });
});
