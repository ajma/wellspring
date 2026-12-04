import { describe, expect, it } from 'vitest';
import { getPlanLimits } from '../src/shared/plans';
import { DEFAULT_PREFERENCES, type Article } from '../src/shared/types';
import { sha256Hex } from '../src/worker/auth';
import { articleRoutes, resolveClientWriteTimestamp } from '../src/worker/routes/articles';
import type { Env } from '../src/worker/env';
import {
  applyPendingOpsToArticles,
  coalescePendingOps,
  evictOfflineArticles,
  queryOfflineArticles,
  type PendingOfflineOp,
} from '../src/client/utils/offline-store';

function makeArticle(overrides: Partial<Article> = {}): Article {
  return {
    id: 'art-1',
    feedId: 'feed-1',
    feedTitle: 'Example Feed',
    feedIconUrl: null,
    feedSiteUrl: null,
    folderId: 'folder-1',
    url: 'https://example.com/1',
    title: 'Sample Article',
    author: 'Jane',
    summary: 'Summary text',
    contentHtml: '<p>Body</p>',
    fullContentHtml: null,
    thumbnailUrl: null,
    publishedAt: 1_750_000_000_000,
    isRead: false,
    isStarred: false,
    isReadLater: false,
    isMuted: false,
    tags: [],
    ...overrides,
  };
}

async function createOfflineArticleHarness(plan: 'free' | 'plus' | 'pro') {
  const rawToken = 'offline-test-token';
  const tokenHash = await sha256Hex(rawToken);
  const now = Date.now();
  const articles = new Map<string, { id: string; published_at: number }>([
    ['art-1', { id: 'art-1', published_at: now - 3600_000 }],
  ]);
  const userArticles = new Map<
    string,
    {
      is_read: number;
      is_starred: number;
      is_read_later: number;
      read_at: number | null;
      starred_at: number | null;
      read_later_at: number | null;
      read_updated_at: number;
      starred_updated_at: number;
      read_later_updated_at: number;
    }
  >();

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
              email: 'user@example.com',
              username: 'User',
              is_admin: 0,
              plan,
              plan_status: 'active',
              plan_expires_at: null,
              preferences_json: JSON.stringify(DEFAULT_PREFERENCES),
              last_active_at: Date.now(),
              created_at: Date.now() - 86_400_000,
            };
          }
          if (sql.includes('last_read_updated_at') && sql.includes('FROM articles a')) {
            const artId = String(binds[2]);
            const art = articles.get(artId);
            if (!art) return null;
            const ua = userArticles.get(artId);
            return {
              published_at: art.published_at,
              is_read: ua?.is_read ?? 0,
              last_read_updated_at: ua?.read_updated_at ?? 0,
            };
          }
          if (sql.includes('last_starred_updated_at') && sql.includes('FROM user_articles')) {
            const artId = String(binds[1]);
            const ua = userArticles.get(artId);
            if (!ua) return null;
            return {
              is_starred: ua.is_starred,
              last_starred_updated_at: ua.starred_updated_at,
            };
          }
          return null;
        },
        async all() {
          return { results: [] };
        },
        async run() {
          if (sql.includes('INSERT INTO user_articles (user_id, article_id, is_read, read_at, read_updated_at)')) {
            const [, articleId, isRead, readAt, readUpdatedAt] = binds as [
              string,
              string,
              number,
              number | null,
              number,
            ];
            const prev = userArticles.get(articleId) ?? {
              is_read: 0,
              is_starred: 0,
              is_read_later: 0,
              read_at: null,
              starred_at: null,
              read_later_at: null,
              read_updated_at: 0,
              starred_updated_at: 0,
              read_later_updated_at: 0,
            };
            if (prev.read_updated_at <= readUpdatedAt) {
              prev.is_read = isRead;
              prev.read_at = isRead ? readAt : null;
              prev.read_updated_at = readUpdatedAt;
            }
            userArticles.set(articleId, prev);
          } else if (sql.includes('INSERT INTO user_articles (user_id, article_id, is_read, is_starred, starred_at, starred_updated_at)')) {
            const [, articleId, , , isStarred, starredAt, starredUpdatedAt] = binds as [
              string,
              string,
              string,
              string,
              number,
              number | null,
              number,
            ];
            const prev = userArticles.get(articleId) ?? {
              is_read: 0,
              is_starred: 0,
              is_read_later: 0,
              read_at: null,
              starred_at: null,
              read_later_at: null,
              read_updated_at: 0,
              starred_updated_at: 0,
              read_later_updated_at: 0,
            };
            if (prev.starred_updated_at <= starredUpdatedAt) {
              prev.is_starred = isStarred;
              prev.starred_at = isStarred ? starredAt : null;
              prev.starred_updated_at = starredUpdatedAt;
            }
            userArticles.set(articleId, prev);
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

  return { env, headers, userArticles };
}

describe('offline reading plan entitlement & bundle gating', () => {
  it('enables offline reading only on Plus and Pro plans', () => {
    expect(getPlanLimits('free').allowOfflineReading).toBe(false);
    expect(getPlanLimits('plus').allowOfflineReading).toBe(true);
    expect(getPlanLimits('pro').allowOfflineReading).toBe(true);
  });

  it('blocks GET /offline-bundle with 403 PLAN_LIMIT_REACHED on Free and allows Plus/Pro', async () => {
    const freeHarness = await createOfflineArticleHarness('free');
    const freeRes = await articleRoutes.fetch(
      new Request('https://wellspring.test/offline-bundle', { headers: freeHarness.headers }),
      freeHarness.env
    );
    expect(freeRes.status).toBe(403);
    const freeBody = (await freeRes.json()) as { code: string; limitType: string };
    expect(freeBody.code).toBe('PLAN_LIMIT_REACHED');
    expect(freeBody.limitType).toBe('offline_reading');

    const plusHarness = await createOfflineArticleHarness('plus');
    const plusRes = await articleRoutes.fetch(
      new Request('https://wellspring.test/offline-bundle', { headers: plusHarness.headers }),
      plusHarness.env
    );
    expect(plusRes.status).toBe(200);
    const plusBody = (await plusRes.json()) as { articles: unknown[]; syncedAt: number };
    expect(Array.isArray(plusBody.articles)).toBe(true);
    expect(typeof plusBody.syncedAt).toBe('number');
  });
});

describe('per-field Last-Write-Wins (LWW) conflict resolution', () => {
  it('clamps future client timestamps to server now to prevent clock skew abuse', () => {
    const now = 1_750_000_000_000;
    expect(resolveClientWriteTimestamp(now + 86_400_000, now)).toBe(now);
    expect(resolveClientWriteTimestamp(now - 60_000, now)).toBe(now - 60_000);
    expect(resolveClientWriteTimestamp(undefined, now)).toBe(now);
  });

  it('preserves newer desktop mark-unread when older offline mobile mark-read replays later', async () => {
    const { env, headers, userArticles } = await createOfflineArticleHarness('pro');
    const now = Date.now();
    const t1005 = now - 25 * 60_000; // Mobile offline read at 10:05
    const t1015 = now - 15 * 60_000; // Desktop online mark-unread at 10:15

    // Desktop marks article unread at 10:15
    const desktopRes = await articleRoutes.fetch(
      new Request('https://wellspring.test/art-1/read', {
        method: 'POST',
        headers,
        body: JSON.stringify({ isRead: false, clientUpdatedAt: t1015 }),
      }),
      env
    );
    expect(desktopRes.status).toBe(200);
    expect(userArticles.get('art-1')?.is_read).toBe(0);

    // Mobile reconnects later and replays its 10:05 offline read -> MUST be skipped as stale
    const mobileReplayRes = await articleRoutes.fetch(
      new Request('https://wellspring.test/art-1/read', {
        method: 'POST',
        headers,
        body: JSON.stringify({ isRead: true, clientUpdatedAt: t1005 }),
      }),
      env
    );
    expect(mobileReplayRes.status).toBe(200);
    const mobileBody = (await mobileReplayRes.json()) as { isRead: boolean; skippedStale?: boolean };
    expect(mobileBody.skippedStale).toBe(true);
    expect(mobileBody.isRead).toBe(false);
    expect(userArticles.get('art-1')?.is_read).toBe(0);

    // A newer mobile read at 10:20 DOES win over 10:15 desktop unread
    const t1020 = now - 10 * 60_000;
    const newerMobileRes = await articleRoutes.fetch(
      new Request('https://wellspring.test/art-1/read', {
        method: 'POST',
        headers,
        body: JSON.stringify({ isRead: true, clientUpdatedAt: t1020 }),
      }),
      env
    );
    expect(newerMobileRes.status).toBe(200);
    expect(userArticles.get('art-1')?.is_read).toBe(1);
  });

  it('tracks star and read timestamps independently so actions on different fields never collide', async () => {
    const { env, headers, userArticles } = await createOfflineArticleHarness('pro');
    const now = Date.now();
    const t1005 = now - 25 * 60_000;
    const t1015 = now - 15 * 60_000;

    // Desktop marks unread at 10:15
    await articleRoutes.fetch(
      new Request('https://wellspring.test/art-1/read', {
        method: 'POST',
        headers,
        body: JSON.stringify({ isRead: false, clientUpdatedAt: t1015 }),
      }),
      env
    );

    // Mobile offline star at 10:05 still succeeds because starred_updated_at is independent
    const starRes = await articleRoutes.fetch(
      new Request('https://wellspring.test/art-1/star', {
        method: 'POST',
        headers,
        body: JSON.stringify({ isStarred: true, clientUpdatedAt: t1005 }),
      }),
      env
    );
    expect(starRes.status).toBe(200);
    expect(userArticles.get('art-1')?.is_read).toBe(0);
    expect(userArticles.get('art-1')?.is_starred).toBe(1);
  });
});

describe('offline store pure helpers', () => {
  it('coalesces redundant single-article mutations keeping the latest timestamp', () => {
    const ops: PendingOfflineOp[] = [
      { id: '1', kind: 'star', articleId: 'a1', isStarred: true, clientUpdatedAt: 100 },
      { id: '2', kind: 'read', articleId: 'a1', isRead: true, clientUpdatedAt: 150 },
      { id: '3', kind: 'star', articleId: 'a1', isStarred: false, clientUpdatedAt: 200 },
      { id: '4', kind: 'star', articleId: 'a1', isStarred: true, clientUpdatedAt: 300 },
    ];
    const coalesced = coalescePendingOps(ops);
    expect(coalesced).toHaveLength(2);
    expect(coalesced[0]).toMatchObject({ kind: 'read', articleId: 'a1', isRead: true, clientUpdatedAt: 150 });
    expect(coalesced[1]).toMatchObject({ kind: 'star', articleId: 'a1', isStarred: true, clientUpdatedAt: 300 });
  });

  it('applies queued ops and queries cached articles by stream, filter, sort, and keyword', () => {
    const base = [
      makeArticle({ id: 'a1', feedId: 'f1', title: 'Cloudflare Workers Guide', publishedAt: 1000 }),
      makeArticle({ id: 'a2', feedId: 'f2', title: 'React 19 Notes', publishedAt: 2000, isStarred: true }),
      makeArticle({ id: 'a3', feedId: 'f1', title: 'SQLite FTS5 Deep Dive', publishedAt: 3000 }),
    ];
    const ops: PendingOfflineOp[] = [
      { id: 'op1', kind: 'read', articleId: 'a3', isRead: true, clientUpdatedAt: 4000 },
      { id: 'op2', kind: 'read_later', articleId: 'a1', isReadLater: true, clientUpdatedAt: 4500 },
    ];

    const reconciled = applyPendingOpsToArticles(base, ops);
    expect(
      queryOfflineArticles(reconciled, {
        stream: { type: 'feed', id: 'f1' },
        filter: 'unread',
        sort: 'newest',
      }).map((a) => a.id)
    ).toEqual(['a1']);

    expect(
      queryOfflineArticles(reconciled, {
        stream: { type: 'read_later' },
        filter: 'all',
        sort: 'newest',
      }).map((a) => a.id)
    ).toEqual(['a1']);

    expect(
      queryOfflineArticles(reconciled, {
        stream: { type: 'all' },
        filter: 'all',
        sort: 'oldest',
        q: 'sqlite',
      }).map((a) => a.id)
    ).toEqual(['a3']);
  });

  it('evicts oldest read articles first while protecting Starred and Read Later items', () => {
    const items = [
      makeArticle({ id: 'old-star', publishedAt: 100, isRead: true, isStarred: true }),
      makeArticle({ id: 'old-read', publishedAt: 200, isRead: true }),
      makeArticle({ id: 'new-unread', publishedAt: 300, isRead: false }),
      makeArticle({ id: 'old-rl', publishedAt: 50, isRead: true, isReadLater: true }),
    ];
    const kept = evictOfflineArticles(items, 3);
    expect(kept.map((a) => a.id).sort()).toEqual(['new-unread', 'old-rl', 'old-star']);
  });
});
