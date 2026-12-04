import { beforeEach, describe, expect, it } from 'vitest';
import workerApp from '../src/worker/index';
import { hashPassword } from '../src/worker/auth';
import { computeFeverApiKey } from '../src/worker/md5';
import { putArticleBody } from '../src/worker/content-store';
import {
  greaderRoutes,
  normalizeGReaderStreamId,
  parseGReaderItemId,
  toLongItemId,
} from '../src/worker/routes/greader';
import { resetMemoryRateLimits } from '../src/worker/security';
import { MARK_UNREAD_MAX_AGE_MS } from '../src/shared/types';
import type { Env } from '../src/worker/env';

interface MockUser {
  id: string;
  email: string;
  username: string;
  plan: string;
  plan_status: string;
  plan_expires_at: number | null;
  fever_api_key: string | null;
  password_hash: string;
  password_salt: string;
}

interface MockFolder {
  id: string;
  user_id: string;
  name: string;
  sort_order: number;
}

interface MockFeed {
  rowid: number;
  id: string;
  url: string;
  title: string;
  site_url: string | null;
  icon_url: string | null;
}

interface MockSub {
  id: string;
  user_id: string;
  feed_id: string;
  folder_id: string | null;
  custom_title: string | null;
  marked_all_read_at: number | null;
  sort_order: number;
  created_at: number;
}

interface MockArticle {
  rowid: number;
  id: string;
  feed_id: string;
  url: string;
  title: string;
  author: string | null;
  summary: string;
  has_content: number;
  has_full_content: number;
  published_at: number;
  created_at: number;
}

interface MockUserArticle {
  user_id: string;
  article_id: string;
  is_read: number;
  is_starred: number;
  is_muted: number;
  read_at: number | null;
  starred_at: number | null;
}

interface MockTag {
  id: string;
  user_id: string;
  name: string;
  color: string;
}

function createMockR2Bucket() {
  const objects = new Map<string, Uint8Array>();
  return {
    async put(key: string, value: ArrayBuffer | Uint8Array | string) {
      const bytes =
        typeof value === 'string'
          ? new TextEncoder().encode(value)
          : value instanceof Uint8Array
          ? value
          : new Uint8Array(value);
      objects.set(key, bytes);
    },
    async get(key: string) {
      const bytes = objects.get(key);
      if (!bytes) return null;
      return {
        async arrayBuffer() {
          return bytes.slice().buffer;
        },
      };
    },
  } as unknown as R2Bucket;
}

async function createGReaderHarness() {
  const now = Date.now();
  const { hash: plusHash, salt: plusSalt } = await hashPassword('main-password-123');
  const { hash: freeHash, salt: freeSalt } = await hashPassword('free-password-123');
  const apiPassword = 'sync-secret-password';

  const users = new Map<string, MockUser>([
    [
      'u-plus',
      {
        id: 'u-plus',
        email: 'plus@example.com',
        username: 'PlusReader',
        plan: 'plus',
        plan_status: 'active',
        plan_expires_at: null,
        fever_api_key: computeFeverApiKey('plus@example.com', apiPassword),
        password_hash: plusHash,
        password_salt: plusSalt,
      },
    ],
    [
      'u-free',
      {
        id: 'u-free',
        email: 'free@example.com',
        username: 'FreeReader',
        plan: 'free',
        plan_status: 'active',
        plan_expires_at: null,
        fever_api_key: null,
        password_hash: freeHash,
        password_salt: freeSalt,
      },
    ],
  ]);

  const folders = new Map<string, MockFolder>([
    ['fl-tech', { id: 'fl-tech', user_id: 'u-plus', name: 'Tech', sort_order: 0 }],
    ['fl-design', { id: 'fl-design', user_id: 'u-plus', name: 'Design', sort_order: 1 }],
  ]);

  const feeds = new Map<string, MockFeed>([
    [
      'f-1',
      {
        rowid: 10,
        id: 'f-1',
        url: 'https://blog.example.com/rss.xml',
        title: 'Example Blog',
        site_url: 'https://blog.example.com',
        icon_url: 'https://blog.example.com/favicon.ico',
      },
    ],
    [
      'f-2',
      {
        rowid: 11,
        id: 'f-2',
        url: 'https://design.example.com/feed.xml',
        title: 'Design Weekly',
        site_url: 'https://design.example.com',
        icon_url: null,
      },
    ],
  ]);

  const subs = new Map<string, MockSub>([
    [
      'sub-1',
      {
        id: 'sub-1',
        user_id: 'u-plus',
        feed_id: 'f-1',
        folder_id: 'fl-tech',
        custom_title: null,
        marked_all_read_at: null,
        sort_order: 0,
        created_at: now - 86_400_000,
      },
    ],
    [
      'sub-2',
      {
        id: 'sub-2',
        user_id: 'u-plus',
        feed_id: 'f-2',
        folder_id: 'fl-design',
        custom_title: null,
        marked_all_read_at: null,
        sort_order: 1,
        created_at: now - 86_400_000,
      },
    ],
  ]);

  const articles = new Map<string, MockArticle>([
    [
      'a-1',
      {
        rowid: 42,
        id: 'a-1',
        feed_id: 'f-1',
        url: 'https://blog.example.com/post-1',
        title: 'Fresh Post',
        author: 'Alice',
        summary: 'Summary 1',
        has_content: 1,
        has_full_content: 0,
        published_at: now - 3_600_000,
        created_at: now - 3_600_000,
      },
    ],
    [
      'a-2',
      {
        rowid: 43,
        id: 'a-2',
        feed_id: 'f-1',
        url: 'https://blog.example.com/post-2',
        title: 'Old Read Post',
        author: 'Bob',
        summary: 'Summary 2',
        has_content: 1,
        has_full_content: 0,
        published_at: now - MARK_UNREAD_MAX_AGE_MS - 86_400_000,
        created_at: now - MARK_UNREAD_MAX_AGE_MS - 86_400_000,
      },
    ],
    [
      'a-3',
      {
        rowid: 44,
        id: 'a-3',
        feed_id: 'f-2',
        url: 'https://design.example.com/post-3',
        title: 'Design Notes',
        author: 'Cara',
        summary: 'Summary 3',
        has_content: 0,
        has_full_content: 0,
        published_at: now - 7_200_000,
        created_at: now - 7_200_000,
      },
    ],
  ]);

  const userArticles = new Map<string, MockUserArticle>([
    [
      'u-plus:a-2',
      {
        user_id: 'u-plus',
        article_id: 'a-2',
        is_read: 1,
        is_starred: 0,
        is_muted: 0,
        read_at: now - 86_400_000,
        starred_at: null,
      },
    ],
  ]);

  const tags = new Map<string, MockTag>([
    ['t-1', { id: 't-1', user_id: 'u-plus', name: 'Reading', color: '#0d9488' }],
  ]);

  const articleTags = new Set<string>(['a-1:t-1']);

  const r2 = createMockR2Bucket();
  await putArticleBody(r2, 'a-1', {
    contentHtml: '<p>Full R2 body for Fresh Post</p>',
    fullContentHtml: null,
  });

  const effectiveIsRead = (userId: string, art: MockArticle): number => {
    const ua = userArticles.get(`${userId}:${art.id}`);
    if (ua) return ua.is_read;
    const sub = Array.from(subs.values()).find((s) => s.user_id === userId && s.feed_id === art.feed_id);
    if (sub?.marked_all_read_at && art.published_at <= sub.marked_all_read_at) return 1;
    return 0;
  };

  const makeStmt = (sql: string) => {
    let binds: unknown[] = [];
    const expectedParams = (sql.match(/\?/g) ?? []).length;
    const assertParamCount = () => {
      if (binds.length !== expectedParams) {
        throw new Error(
          `Mock D1 bind mismatch: expected ${expectedParams} params, got ${binds.length} for SQL: ${sql}`
        );
      }
    };
    const stmt = {
      bind(...args: unknown[]) {
        binds = args;
        return stmt;
      },
      async first() {
        assertParamCount();
        if (sql.includes('FROM users') && sql.includes('WHERE LOWER(email) = ?')) {
          const email = String(binds[0]);
          for (const u of users.values()) if (u.email === email) return u;
          return null;
        }
        if (sql.includes('FROM users') && sql.includes('WHERE id = ?')) {
          return users.get(String(binds[0])) ?? null;
        }
        if (sql.includes('FROM folders WHERE user_id = ? AND name = ?')) {
          for (const fl of folders.values()) {
            if (fl.user_id === String(binds[0]) && fl.name === String(binds[1])) return fl;
          }
          return null;
        }
        if (sql.includes('FROM tags WHERE user_id = ? AND name = ?')) {
          for (const t of tags.values()) {
            if (t.user_id === String(binds[0]) && t.name === String(binds[1])) return t;
          }
          return null;
        }
        if (sql.includes('SELECT COUNT(*) AS count FROM folders')) {
          const cnt = Array.from(folders.values()).filter((f) => f.user_id === String(binds[0])).length;
          return { count: cnt };
        }
        if (sql.includes('SELECT COUNT(*) AS count FROM tags')) {
          const cnt = Array.from(tags.values()).filter((t) => t.user_id === String(binds[0])).length;
          return { count: cnt };
        }
        if (sql.includes('MAX(sort_order)')) {
          return { max_order: 0 };
        }
        if (sql.includes('FROM subscriptions s') && sql.includes('WHERE s.user_id = ? AND f.url = ?')) {
          const uid = String(binds[0]);
          const url = String(binds[1]);
          for (const sub of subs.values()) {
            if (sub.user_id !== uid) continue;
            const f = feeds.get(sub.feed_id);
            if (f && f.url === url) return f;
          }
          return null;
        }
        return null;
      },
      async all() {
        assertParamCount();
        if (sql.includes('FROM subscriptions s') && sql.includes('ORDER BY s.sort_order')) {
          const uid = String(binds[0]);
          const results = Array.from(subs.values())
            .filter((s) => s.user_id === uid)
            .map((s) => {
              const f = feeds.get(s.feed_id)!;
              const fl = s.folder_id ? folders.get(s.folder_id) : null;
              return {
                sub_id: s.id,
                custom_title: s.custom_title,
                created_at: s.created_at,
                feed_id: f.id,
                feed_rowid: f.rowid,
                url: f.url,
                title: f.title,
                site_url: f.site_url,
                icon_url: f.icon_url,
                folder_name: fl?.name ?? null,
              };
            });
          return { results };
        }
        if (sql.includes('SELECT name FROM folders WHERE user_id = ?')) {
          const uid = String(binds[0]);
          return { results: Array.from(folders.values()).filter((f) => f.user_id === uid) };
        }
        if (sql.includes('SELECT name FROM tags WHERE user_id = ?')) {
          const uid = String(binds[0]);
          return { results: Array.from(tags.values()).filter((t) => t.user_id === uid) };
        }
        if (sql.includes('COUNT(*) AS unread_count')) {
          const uid = String(binds[0]);
          const cutoff = binds.length > 2 ? Number(binds[2]) : null;
          const byFeed = new Map<string, { feed_url: string; folder_name: string | null; unread_count: number; newest_ms: number }>();
          for (const a of articles.values()) {
            const sub = Array.from(subs.values()).find((s) => s.user_id === uid && s.feed_id === a.feed_id);
            if (!sub) continue;
            if (cutoff !== null && a.published_at < cutoff) continue;
            if (effectiveIsRead(uid, a) !== 0) continue;
            const f = feeds.get(a.feed_id)!;
            const fl = sub.folder_id ? folders.get(sub.folder_id) : null;
            const prev = byFeed.get(f.id) ?? {
              feed_url: f.url,
              folder_name: fl?.name ?? null,
              unread_count: 0,
              newest_ms: 0,
            };
            prev.unread_count += 1;
            prev.newest_ms = Math.max(prev.newest_ms, a.published_at);
            byFeed.set(f.id, prev);
          }
          return { results: Array.from(byFeed.values()) };
        }
        if (sql.includes('SELECT atg.article_id, t.name')) {
          const uid = String(binds[0]);
          const artIds = new Set(binds.slice(1).map(String));
          const results: Array<{ article_id: string; name: string }> = [];
          for (const pair of articleTags) {
            const [aid, tid] = pair.split(':');
            const t = tags.get(tid);
            if (t && t.user_id === uid && artIds.has(aid)) {
              results.push({ article_id: aid, name: t.name });
            }
          }
          return { results };
        }
        if (sql.includes('WHERE a.rowid IN')) {
          const uid = String(binds[0]);
          const rowids = new Set(binds.slice(2).map(Number));
          const results = Array.from(articles.values())
            .filter((a) => rowids.has(a.rowid))
            .map((a) => {
              const f = feeds.get(a.feed_id)!;
              const sub = Array.from(subs.values()).find((s) => s.user_id === uid && s.feed_id === a.feed_id);
              const fl = sub?.folder_id ? folders.get(sub.folder_id) : null;
              const ua = userArticles.get(`${uid}:${a.id}`);
              return {
                ...a,
                feed_url: f.url,
                feed_title: sub?.custom_title || f.title,
                feed_site_url: f.site_url,
                folder_name: fl?.name ?? null,
                is_read: effectiveIsRead(uid, a),
                is_starred: ua?.is_starred ?? 0,
              };
            });
          return { results };
        }
        if (sql.includes('FROM articles a') && sql.includes('ORDER BY a.published_at')) {
          const uid = String(binds[0]);
          const excludeRead = sql.includes('END) = 0');
          const onlyStarred = sql.includes('COALESCE(ua.is_starred, 0) = 1');
          const excludeStarred = sql.includes('COALESCE(ua.is_starred, 0) = 0');
          const hasTagJoin = sql.includes('JOIN article_tags atg');
          const hasFeedFilter = sql.includes('a.feed_id = ?');
          const hasFolderFilter = sql.includes('s.folder_id = ?');
          const hasOt = sql.includes('a.published_at >= ?');
          const hasNt = sql.includes('a.published_at <= ?');
          const oldestFirst = sql.includes('ORDER BY a.published_at ASC');

          // Parse dynamic positional binds in exact SQL order
          let idx = 2; // subJoin(uid), ua(uid)
          let filterTagName: string | null = null;
          if (hasTagJoin) {
            idx += 1; // tg.user_id
            filterTagName = String(binds[idx++]);
          }
          let filterFeedId: string | null = null;
          if (hasFeedFilter) filterFeedId = String(binds[idx++]);
          let filterFolderId: string | null = null;
          if (hasFolderFilter) filterFolderId = String(binds[idx++]);

          // Count how many `a.published_at >= ?` exist (archiveCutoffMs + otSec)
          const gteMatches = sql.match(/a\.published_at >= \?/g) ?? [];
          let minPublishedMs = 0;
          for (let i = 0; i < gteMatches.length; i++) {
            minPublishedMs = Math.max(minPublishedMs, Number(binds[idx++]));
          }
          let maxPublishedMs = Number.POSITIVE_INFINITY;
          if (hasNt) {
            maxPublishedMs = Number(binds[idx++]);
          }

          const limit = Number(binds[binds.length - 2]);
          const offset = Number(binds[binds.length - 1]);
          let list = Array.from(articles.values()).filter((a) => {
            const sub = Array.from(subs.values()).find((s) => s.user_id === uid && s.feed_id === a.feed_id);
            const ua = userArticles.get(`${uid}:${a.id}`);
            if (!sub && !onlyStarred) return false;
            if (onlyStarred && !ua?.is_starred) return false;
            if (excludeStarred && ua?.is_starred) return false;
            if (excludeRead && effectiveIsRead(uid, a) !== 0) return false;
            if (filterFeedId && a.feed_id !== filterFeedId) return false;
            if (filterFolderId && sub?.folder_id !== filterFolderId) return false;
            if (filterTagName) {
              const matchingTag = Array.from(tags.values()).find(
                (t) => t.user_id === uid && t.name === filterTagName
              );
              if (!matchingTag || !articleTags.has(`${a.id}:${matchingTag.id}`)) return false;
            }
            if (hasOt && a.published_at < minPublishedMs) return false;
            if (a.published_at > maxPublishedMs) return false;
            return true;
          });
          list.sort((a, b) =>
            oldestFirst ? a.published_at - b.published_at : b.published_at - a.published_at
          );
          list = list.slice(offset, offset + limit);
          return {
            results: list.map((a) => {
              const f = feeds.get(a.feed_id)!;
              const sub = Array.from(subs.values()).find((s) => s.user_id === uid && s.feed_id === a.feed_id);
              const fl = sub?.folder_id ? folders.get(sub.folder_id) : null;
              const ua = userArticles.get(`${uid}:${a.id}`);
              return {
                ...a,
                feed_url: f.url,
                feed_title: sub?.custom_title || f.title,
                feed_site_url: f.site_url,
                folder_name: fl?.name ?? null,
                is_read: effectiveIsRead(uid, a),
                is_starred: ua?.is_starred ?? 0,
              };
            }),
          };
        }
        return { results: [] };
      },
      async run() {
        assertParamCount();
        if (sql.includes('INSERT INTO user_articles (user_id, article_id, is_read, read_at)') && sql.includes('VALUES (?, ?, 1, ?)')) {
          const [uid, aid, readAt] = binds;
          const key = `${uid}:${aid}`;
          const prev = userArticles.get(key) ?? {
            user_id: String(uid),
            article_id: String(aid),
            is_read: 1,
            is_starred: 0,
            is_muted: 0,
            read_at: null,
            starred_at: null,
          };
          prev.is_read = 1;
          prev.read_at = prev.read_at ?? Number(readAt);
          userArticles.set(key, prev);
        } else if (sql.includes('VALUES (?, ?, 0, NULL)')) {
          const [uid, aid] = binds;
          const key = `${uid}:${aid}`;
          const prev = userArticles.get(key) ?? {
            user_id: String(uid),
            article_id: String(aid),
            is_read: 0,
            is_starred: 0,
            is_muted: 0,
            read_at: null,
            starred_at: null,
          };
          prev.is_read = 0;
          prev.read_at = null;
          userArticles.set(key, prev);
        } else if (sql.includes('is_starred, starred_at')) {
          const [uid, aid, isRead, isStarred, starredAt] = binds;
          const key = `${uid}:${aid}`;
          const prev = userArticles.get(key) ?? {
            user_id: String(uid),
            article_id: String(aid),
            is_read: Number(isRead),
            is_starred: 0,
            is_muted: 0,
            read_at: null,
            starred_at: null,
          };
          prev.is_starred = Number(isStarred);
          prev.starred_at = prev.is_starred ? Number(starredAt) : null;
          userArticles.set(key, prev);
        } else if (sql.startsWith('INSERT INTO tags')) {
          const [id, uid, name, color] = binds;
          tags.set(String(id), { id: String(id), user_id: String(uid), name: String(name), color: String(color) });
        } else if (sql.startsWith('INSERT OR IGNORE INTO article_tags')) {
          articleTags.add(`${binds[0]}:${binds[1]}`);
        } else if (sql.startsWith('DELETE FROM article_tags')) {
          articleTags.delete(`${binds[0]}:${binds[1]}`);
        } else if (sql.includes('SET marked_all_read_at')) {
          const cutoff = Number(binds[0]);
          const uid = String(binds[1]);
          const scopedFeed = sql.includes('AND feed_id = ?') ? String(binds[2]) : null;
          const scopedFolder = sql.includes('AND folder_id = ?') ? String(binds[2]) : null;
          for (const sub of subs.values()) {
            if (sub.user_id !== uid) continue;
            if (scopedFeed && sub.feed_id !== scopedFeed) continue;
            if (scopedFolder && sub.folder_id !== scopedFolder) continue;
            sub.marked_all_read_at = Math.max(sub.marked_all_read_at ?? 0, cutoff);
          }
        } else if (sql.startsWith('UPDATE subscriptions SET folder_id = NULL WHERE user_id = ? AND folder_id = ?')) {
          const [uid, folderId] = binds;
          for (const sub of subs.values()) {
            if (sub.user_id === String(uid) && sub.folder_id === String(folderId)) {
              sub.folder_id = null;
            }
          }
        } else if (sql.startsWith('INSERT INTO folders')) {
          const [id, uid, name, sortOrder] = binds;
          folders.set(String(id), {
            id: String(id),
            user_id: String(uid),
            name: String(name),
            sort_order: Number(sortOrder),
          });
        } else if (sql.startsWith('UPDATE folders SET name = ?')) {
          const [newName, uid, oldName] = binds;
          for (const fl of folders.values()) {
            if (fl.user_id === String(uid) && fl.name === String(oldName)) fl.name = String(newName);
          }
        } else if (sql.startsWith('UPDATE subscriptions SET')) {
          const uid = String(binds[binds.length - 2]);
          const fid = String(binds[binds.length - 1]);
          for (const sub of subs.values()) {
            if (sub.user_id === uid && sub.feed_id === fid) {
              if (sql.includes('custom_title = ?')) sub.custom_title = binds[0] ? String(binds[0]) : null;
              if (sql.includes('folder_id = ?')) {
                const idx = sql.includes('custom_title = ?') ? 1 : 0;
                sub.folder_id = String(binds[idx]);
              }
            }
          }
        } else if (sql.startsWith('DELETE FROM subscriptions WHERE user_id = ? AND feed_id = ?')) {
          for (const [sid, sub] of subs) {
            if (sub.user_id === String(binds[0]) && sub.feed_id === String(binds[1])) subs.delete(sid);
          }
        } else if (sql.startsWith('DELETE FROM folders')) {
          folders.delete(String(binds[0]));
        } else if (sql.startsWith('DELETE FROM tags')) {
          for (const [tid, t] of tags) {
            if (t.user_id === String(binds[0]) && t.name === String(binds[1])) tags.delete(tid);
          }
        }
        return { success: true, meta: { changes: 1 } };
      },
    };
    return stmt;
  };

  const db = {
    prepare(sql: string) {
      return makeStmt(sql);
    },
    async batch(stmts: Array<{ run(): Promise<unknown> }>) {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    },
  } as unknown as D1Database;

  const env: Env = {
    DB: db,
    ANALYTICS_DB: {} as D1Database,
    OPS_DB: {} as D1Database,
    CONTENT_BUCKET: r2,
    CACHE_KV: undefined as unknown as KVNamespace,
  };

  return { env, users, subs, folders, feeds, articles, tags, articleTags, userArticles, apiPassword, now };
}

describe('Google Reader API ID & stream helpers', () => {
  it('encodes and parses long hex, padded hex, short hex, and decimal item IDs', () => {
    expect(toLongItemId(42)).toBe('tag:google.com,2005:reader/item/000000000000002a');
    expect(parseGReaderItemId('tag:google.com,2005:reader/item/000000000000002a')).toBe(42);
    expect(parseGReaderItemId('000000000000002a')).toBe(42);
    expect(parseGReaderItemId('2a')).toBe(42);
    expect(parseGReaderItemId('42')).toBe(42);
    expect(parseGReaderItemId('not-an-id')).toBeNull();
    expect(normalizeGReaderStreamId('user/123456/label/Tech')).toBe('user/-/label/Tech');
  });
});

describe('Google Reader API endpoints', () => {
  beforeEach(() => {
    resetMemoryRateLimits();
  });

  it('authenticates Plus/Pro users via API password or account password and rejects Free plan or rotated keys', async () => {
    const h = await createGReaderHarness();

    // Free user rejected with 403 UpgradeRequired
    const freeRes = await greaderRoutes.request(
      '/accounts/ClientLogin',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'cf-connecting-ip': '203.0.113.1' },
        body: new URLSearchParams({ Email: 'free@example.com', Passwd: 'free-password-123' }).toString(),
      },
      h.env
    );
    expect(freeRes.status).toBe(403);
    expect(await freeRes.text()).toContain('UpgradeRequired');

    // Plus user succeeds with dedicated API password
    const loginRes = await greaderRoutes.request(
      '/accounts/ClientLogin',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'cf-connecting-ip': '203.0.113.2' },
        body: new URLSearchParams({ Email: 'plus@example.com', Passwd: h.apiPassword }).toString(),
      },
      h.env
    );
    expect(loginRes.status).toBe(200);
    const loginBody = await loginRes.text();
    const authToken = loginBody.match(/Auth=(.+)/)?.[1]?.trim();
    expect(authToken).toBeTruthy();

    // Token works on /user-info and /token
    const infoRes = await greaderRoutes.request(
      '/reader/api/0/user-info',
      { headers: { Authorization: `GoogleLogin auth=${authToken}` } },
      h.env
    );
    expect(infoRes.status).toBe(200);
    expect(await infoRes.json()).toMatchObject({ userId: 'u-plus', userEmail: 'plus@example.com' });

    const tokRes = await greaderRoutes.request(
      '/reader/api/0/token',
      { headers: { Authorization: `GoogleLogin auth=${authToken}` } },
      h.env
    );
    expect(tokRes.status).toBe(200);
    expect((await tokRes.text()).length).toBeGreaterThan(10);

    // Rotating/disabling API password immediately invalidates old Auth token
    h.users.get('u-plus')!.fever_api_key = null;
    const revokedRes = await greaderRoutes.request(
      '/reader/api/0/user-info',
      { headers: { Authorization: `GoogleLogin auth=${authToken}` } },
      h.env
    );
    expect(revokedRes.status).toBe(401);
  });

  it('serves subscriptions, tags, unread counts, item IDs, and R2-hydrated item contents', async () => {
    const h = await createGReaderHarness();
    const loginRes = await greaderRoutes.request(
      '/accounts/ClientLogin',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'cf-connecting-ip': '203.0.113.3' },
        body: new URLSearchParams({ Email: 'plus@example.com', Passwd: h.apiPassword }).toString(),
      },
      h.env
    );
    const authToken = (await loginRes.text()).match(/Auth=(.+)/)![1].trim();
    const headers = { Authorization: `GoogleLogin auth=${authToken}` };

    const subRes = await greaderRoutes.request('/reader/api/0/subscription/list', { headers }, h.env);
    expect(subRes.status).toBe(200);
    const subData = (await subRes.json()) as { subscriptions: Array<{ id: string; categories: Array<{ label: string }> }> };
    expect(subData.subscriptions[0].id).toBe('feed/https://blog.example.com/rss.xml');
    expect(subData.subscriptions[0].categories[0].label).toBe('Tech');

    const tagRes = await greaderRoutes.request('/reader/api/0/tag/list', { headers }, h.env);
    const tagData = (await tagRes.json()) as { tags: Array<{ id: string; type?: string }> };
    expect(tagData.tags.some((t) => t.id === 'user/-/label/Tech' && t.type === 'folder')).toBe(true);
    expect(tagData.tags.some((t) => t.id === 'user/-/label/Reading' && t.type === 'tag')).toBe(true);

    const unreadRes = await greaderRoutes.request('/reader/api/0/unread-count', { headers }, h.env);
    const unreadData = (await unreadRes.json()) as { unreadcounts: Array<{ id: string; count: number }> };
    expect(unreadData.unreadcounts.find((u) => u.id === 'user/-/state/com.google/reading-list')?.count).toBe(2);

    // stream/items/ids excluding read returns decimal rowids 42 & 44 (newest first)
    const idsRes = await greaderRoutes.request(
      '/reader/api/0/stream/items/ids?s=user/-/state/com.google/reading-list&xt=user/-/state/com.google/read',
      { headers },
      h.env
    );
    const idsData = (await idsRes.json()) as { itemRefs: Array<{ id: string }> };
    expect(idsData.itemRefs.map((r) => r.id)).toEqual(['42', '44']);

    // stream/items/contents hydrates R2 body & custom tags
    const contentsRes = await greaderRoutes.request(
      '/reader/api/0/stream/items/contents',
      {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ i: toLongItemId(42) }).toString(),
      },
      h.env
    );
    const contentsData = (await contentsRes.json()) as {
      items: Array<{ id: string; summary: { content: string }; categories: string[] }>;
    };
    expect(contentsData.items).toHaveLength(1);
    expect(contentsData.items[0].id).toBe(toLongItemId(42));
    expect(contentsData.items[0].summary.content).toContain('Full R2 body for Fresh Post');
    expect(contentsData.items[0].categories).toContain('user/-/label/Reading');
  });

  it('supports edit-tag (read/unread/30d lock/star/custom tag), mark-all-as-read, and folder/subscription edits', async () => {
    const h = await createGReaderHarness();
    const loginRes = await greaderRoutes.request(
      '/accounts/ClientLogin',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'cf-connecting-ip': '203.0.113.4' },
        body: new URLSearchParams({ Email: 'plus@example.com', Passwd: h.apiPassword }).toString(),
      },
      h.env
    );
    const authToken = (await loginRes.text()).match(/Auth=(.+)/)![1].trim();
    const headers = {
      Authorization: `GoogleLogin auth=${authToken}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    };

    // 1. Star + add new custom tag on article 42 (unread) -> preserves unread state & creates tag
    const editRes = await greaderRoutes.request(
      '/reader/api/0/edit-tag',
      {
        method: 'POST',
        headers,
        body: new URLSearchParams([
          ['i', '42'],
          ['a', 'user/-/state/com.google/starred'],
          ['a', 'user/-/label/DeepDive'],
        ]).toString(),
      },
      h.env
    );
    expect(editRes.status).toBe(200);
    expect(await editRes.text()).toBe('OK');
    expect(h.userArticles.get('u-plus:a-1')?.is_starred).toBe(1);
    expect(h.userArticles.get('u-plus:a-1')?.is_read).toBe(0);
    expect(Array.from(h.tags.values()).some((t) => t.name === 'DeepDive')).toBe(true);

    // 2. Attempting to mark >30-day-old read article (rowid 43) back to unread must be ignored
    await greaderRoutes.request(
      '/reader/api/0/edit-tag',
      {
        method: 'POST',
        headers,
        body: new URLSearchParams([
          ['i', toLongItemId(43)],
          ['r', 'user/-/state/com.google/read'],
        ]).toString(),
      },
      h.env
    );
    expect(h.userArticles.get('u-plus:a-2')?.is_read).toBe(1);

    // 3. mark-all-as-read with microsecond ts updates subscriptions.marked_all_read_at watermark
    const markAllTsUsec = Date.now() * 1000;
    const markAllRes = await greaderRoutes.request(
      '/reader/api/0/mark-all-as-read',
      {
        method: 'POST',
        headers,
        body: new URLSearchParams({
          s: 'user/-/state/com.google/reading-list',
          ts: String(markAllTsUsec),
        }).toString(),
      },
      h.env
    );
    expect(markAllRes.status).toBe(200);
    expect(h.subs.get('sub-1')?.marked_all_read_at).toBe(Math.floor(markAllTsUsec / 1000));

    // 4. subscription/edit renames feed title & moves folder; rename-tag renames folder
    await greaderRoutes.request(
      '/reader/api/0/subscription/edit',
      {
        method: 'POST',
        headers,
        body: new URLSearchParams({
          ac: 'edit',
          s: 'feed/https://blog.example.com/rss.xml',
          t: 'Renamed Blog',
          a: 'user/-/label/News',
        }).toString(),
      },
      h.env
    );
    expect(h.subs.get('sub-1')?.custom_title).toBe('Renamed Blog');
    expect(Array.from(h.folders.values()).some((f) => f.name === 'News')).toBe(true);

    await greaderRoutes.request(
      '/reader/api/0/rename-tag',
      {
        method: 'POST',
        headers,
        body: new URLSearchParams({
          s: 'user/-/label/News',
          dest: 'user/-/label/DailyNews',
        }).toString(),
      },
      h.env
    );
    expect(Array.from(h.folders.values()).some((f) => f.name === 'DailyNews')).toBe(true);
  });

  it('supports GET ClientLogin with main account password and enforces rate limiting (429)', async () => {
    const h = await createGReaderHarness();

    // GET /accounts/ClientLogin using main account PBKDF2 password
    const getLoginRes = await greaderRoutes.request(
      '/accounts/ClientLogin?Email=plus%40example.com&Passwd=main-password-123',
      { headers: { 'cf-connecting-ip': '203.0.113.10' } },
      h.env
    );
    expect(getLoginRes.status).toBe(200);
    const token = (await getLoginRes.text()).match(/Auth=(.+)/)?.[1]?.trim();
    expect(token).toBeTruthy();

    // Rate limiting: 20 attempts per 15 minutes per IP -> 21st returns 429
    const ip = '203.0.113.99';
    for (let i = 0; i < 20; i++) {
      const r = await greaderRoutes.request(
        '/accounts/ClientLogin',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'cf-connecting-ip': ip },
          body: new URLSearchParams({ Email: 'plus@example.com', Passwd: 'wrong' }).toString(),
        },
        h.env
      );
      expect(r.status).toBe(403);
    }
    const blocked = await greaderRoutes.request(
      '/accounts/ClientLogin',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'cf-connecting-ip': ip },
        body: new URLSearchParams({ Email: 'plus@example.com', Passwd: h.apiPassword }).toString(),
      },
      h.env
    );
    expect(blocked.status).toBe(429);
    expect(await blocked.text()).toContain('TooManyRequests');
  });

  it('supports stream/contents/* pagination (n/c), oldest-first (r=o), timestamp bounds, feed, folder, tag, and starred streams', async () => {
    const h = await createGReaderHarness();
    const loginRes = await greaderRoutes.request(
      '/accounts/ClientLogin',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'cf-connecting-ip': '203.0.113.11' },
        body: new URLSearchParams({ Email: 'plus@example.com', Passwd: h.apiPassword }).toString(),
      },
      h.env
    );
    const authToken = (await loginRes.text()).match(/Auth=(.+)/)![1].trim();
    const headers = { Authorization: `GoogleLogin auth=${authToken}` };

    // Pagination: n=1 newest-first returns a-1 + continuation="1", then c=1 returns a-3 + continuation="2"
    const page1Res = await greaderRoutes.request(
      '/reader/api/0/stream/contents/user/-/state/com.google/reading-list?n=1',
      { headers },
      h.env
    );
    expect(page1Res.status).toBe(200);
    const page1 = (await page1Res.json()) as { items: Array<{ id: string }>; continuation?: string };
    expect(page1.items.map((i) => i.id)).toEqual([toLongItemId(42)]);
    expect(page1.continuation).toBe('1');

    const page2Res = await greaderRoutes.request(
      '/reader/api/0/stream/contents/user/-/state/com.google/reading-list?n=1&c=1',
      { headers },
      h.env
    );
    const page2 = (await page2Res.json()) as { items: Array<{ id: string }>; continuation?: string };
    expect(page2.items.map((i) => i.id)).toEqual([toLongItemId(44)]);
    expect(page2.continuation).toBe('2');

    // Oldest-first ordering (r=o) puts a-2 (oldest) first
    const oldestRes = await greaderRoutes.request(
      '/reader/api/0/stream/items/ids?s=user/-/state/com.google/reading-list&r=o&n=3',
      { headers },
      h.env
    );
    const oldest = (await oldestRes.json()) as { itemRefs: Array<{ id: string }> };
    expect(oldest.itemRefs.map((r) => r.id)).toEqual(['43', '44', '42']);

    // Timestamp bounds: ot excludes old post (a-2), nt excludes newest post (a-1) -> leaves only a-3
    const otSec = Math.floor((h.now - 10_800_000) / 1000);
    const ntSec = Math.floor((h.now - 5_400_000) / 1000);
    const boundedRes = await greaderRoutes.request(
      `/reader/api/0/stream/items/ids?s=user/-/state/com.google/reading-list&ot=${otSec}&nt=${ntSec}`,
      { headers },
      h.env
    );
    const bounded = (await boundedRes.json()) as { itemRefs: Array<{ id: string }> };
    expect(bounded.itemRefs.map((r) => r.id)).toEqual(['44']);

    // Single feed stream: feed/https://design.example.com/feed.xml -> only a-3
    const feedRes = await greaderRoutes.request(
      `/reader/api/0/stream/contents/${encodeURIComponent('feed/https://design.example.com/feed.xml')}`,
      { headers },
      h.env
    );
    const feedData = (await feedRes.json()) as { items: Array<{ id: string }> };
    expect(feedData.items.map((i) => i.id)).toEqual([toLongItemId(44)]);

    // Folder stream: user/-/label/Design -> only a-3
    const folderRes = await greaderRoutes.request(
      '/reader/api/0/stream/contents/user/-/label/Design',
      { headers },
      h.env
    );
    const folderData = (await folderRes.json()) as { items: Array<{ id: string }> };
    expect(folderData.items.map((i) => i.id)).toEqual([toLongItemId(44)]);

    // Custom tag stream: user/-/label/Reading -> only a-1 (validates SQL ? bind count too!)
    const tagStreamRes = await greaderRoutes.request(
      '/reader/api/0/stream/contents/user/-/label/Reading',
      { headers },
      h.env
    );
    expect(tagStreamRes.status).toBe(200);
    const tagStreamData = (await tagStreamRes.json()) as { items: Array<{ id: string }> };
    expect(tagStreamData.items.map((i) => i.id)).toEqual([toLongItemId(42)]);

    // Starred stream after starring a-3
    await greaderRoutes.request(
      '/reader/api/0/edit-tag',
      {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ i: '44', a: 'user/-/state/com.google/starred' }).toString(),
      },
      h.env
    );
    const starredRes = await greaderRoutes.request(
      '/reader/api/0/stream/contents/user/-/state/com.google/starred',
      { headers },
      h.env
    );
    const starredData = (await starredRes.json()) as { items: Array<{ id: string }> };
    expect(starredData.items.map((i) => i.id)).toEqual([toLongItemId(44)]);
  });

  it('preserves watermark read state when starring, unreads recent articles, and removes stars/tags', async () => {
    const h = await createGReaderHarness();
    const loginRes = await greaderRoutes.request(
      '/accounts/ClientLogin',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'cf-connecting-ip': '203.0.113.12' },
        body: new URLSearchParams({ Email: 'plus@example.com', Passwd: h.apiPassword }).toString(),
      },
      h.env
    );
    const authToken = (await loginRes.text()).match(/Auth=(.+)/)![1].trim();
    const headers = {
      Authorization: `GoogleLogin auth=${authToken}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    };

    // Set watermark on sub-2 so a-3 is effectively read with NO user_articles row
    h.subs.get('sub-2')!.marked_all_read_at = h.now;
    expect(h.userArticles.has('u-plus:a-3')).toBe(false);

    // Starring a-3 must preserve is_read = 1 (not resurrect it as unread)
    await greaderRoutes.request(
      '/reader/api/0/edit-tag',
      {
        method: 'POST',
        headers,
        body: new URLSearchParams({ i: '44', a: 'user/-/state/com.google/starred' }).toString(),
      },
      h.env
    );
    expect(h.userArticles.get('u-plus:a-3')?.is_starred).toBe(1);
    expect(h.userArticles.get('u-plus:a-3')?.is_read).toBe(1);

    // Recent (<30d) read article CAN be marked unread via r=read and unstarred via r=starred
    await greaderRoutes.request(
      '/reader/api/0/edit-tag',
      {
        method: 'POST',
        headers,
        body: new URLSearchParams([
          ['i', '44'],
          ['r', 'user/-/state/com.google/read'],
          ['r', 'user/-/state/com.google/starred'],
        ]).toString(),
      },
      h.env
    );
    expect(h.userArticles.get('u-plus:a-3')?.is_read).toBe(0);
    expect(h.userArticles.get('u-plus:a-3')?.is_starred).toBe(0);

    // Remove existing custom tag Reading from a-1
    expect(h.articleTags.has('a-1:t-1')).toBe(true);
    await greaderRoutes.request(
      '/reader/api/0/edit-tag',
      {
        method: 'POST',
        headers,
        body: new URLSearchParams({ i: '42', r: 'user/-/label/Reading' }).toString(),
      },
      h.env
    );
    expect(h.articleTags.has('a-1:t-1')).toBe(false);
  });

  it('scopes mark-all-as-read to single feed or folder and normalizes s/ms/us timestamps', async () => {
    const h = await createGReaderHarness();
    const loginRes = await greaderRoutes.request(
      '/accounts/ClientLogin',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'cf-connecting-ip': '203.0.113.13' },
        body: new URLSearchParams({ Email: 'plus@example.com', Passwd: h.apiPassword }).toString(),
      },
      h.env
    );
    const authToken = (await loginRes.text()).match(/Auth=(.+)/)![1].trim();
    const headers = {
      Authorization: `GoogleLogin auth=${authToken}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    };

    // Feed-scoped mark-all-as-read with seconds timestamp only updates sub-1
    const tsSec = Math.floor(h.now / 1000) - 60;
    await greaderRoutes.request(
      '/reader/api/0/mark-all-as-read',
      {
        method: 'POST',
        headers,
        body: new URLSearchParams({
          s: 'feed/https://blog.example.com/rss.xml',
          ts: String(tsSec),
        }).toString(),
      },
      h.env
    );
    expect(h.subs.get('sub-1')?.marked_all_read_at).toBe(tsSec * 1000);
    expect(h.subs.get('sub-2')?.marked_all_read_at).toBeNull();

    // Folder-scoped mark-all-as-read with millisecond timestamp only updates sub-2
    const tsMs = h.now - 30_000;
    await greaderRoutes.request(
      '/reader/api/0/mark-all-as-read',
      {
        method: 'POST',
        headers,
        body: new URLSearchParams({
          s: 'user/-/label/Design',
          ts: String(tsMs),
        }).toString(),
      },
      h.env
    );
    expect(h.subs.get('sub-2')?.marked_all_read_at).toBe(tsMs);
    expect(h.subs.get('sub-1')?.marked_all_read_at).toBe(tsSec * 1000);
  });

  it('supports unsubscribe and disable-tag for folders and custom tags', async () => {
    const h = await createGReaderHarness();
    const loginRes = await greaderRoutes.request(
      '/accounts/ClientLogin',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'cf-connecting-ip': '203.0.113.14' },
        body: new URLSearchParams({ Email: 'plus@example.com', Passwd: h.apiPassword }).toString(),
      },
      h.env
    );
    const authToken = (await loginRes.text()).match(/Auth=(.+)/)![1].trim();
    const headers = {
      Authorization: `GoogleLogin auth=${authToken}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    };

    // disable-tag on folder unassigns folder_id without deleting subscription
    const disableFolderRes = await greaderRoutes.request(
      '/reader/api/0/disable-tag',
      {
        method: 'POST',
        headers,
        body: new URLSearchParams({ s: 'user/-/label/Tech' }).toString(),
      },
      h.env
    );
    expect(disableFolderRes.status).toBe(200);
    expect(h.folders.has('fl-tech')).toBe(false);
    expect(h.subs.get('sub-1')?.folder_id).toBeNull();

    // disable-tag on custom tag removes the tag
    const disableTagRes = await greaderRoutes.request(
      '/reader/api/0/disable-tag',
      {
        method: 'POST',
        headers,
        body: new URLSearchParams({ s: 'user/-/label/Reading' }).toString(),
      },
      h.env
    );
    expect(disableTagRes.status).toBe(200);
    expect(h.tags.has('t-1')).toBe(false);

    // subscription/edit ac=unsubscribe removes the subscription
    const unsubRes = await greaderRoutes.request(
      '/reader/api/0/subscription/edit',
      {
        method: 'POST',
        headers,
        body: new URLSearchParams({
          ac: 'unsubscribe',
          s: 'feed/https://design.example.com/feed.xml',
        }).toString(),
      },
      h.env
    );
    expect(unsubRes.status).toBe(200);
    expect(h.subs.has('sub-2')).toBe(false);
  });

  it('mounts both /api/greader and /api/greader.php ahead of cookie-based requireAuth middleware', async () => {
    const h = await createGReaderHarness();
    const ctx = {} as ExecutionContext;

    for (const prefix of ['/api/greader', '/api/greader.php']) {
      const loginReq = new Request(`https://reader.example.com${prefix}/accounts/ClientLogin`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'cf-connecting-ip': '203.0.113.15',
        },
        body: new URLSearchParams({ Email: 'plus@example.com', Passwd: h.apiPassword }).toString(),
      });
      const loginRes = await workerApp.fetch(loginReq, h.env, ctx);
      expect(loginRes.status).toBe(200);
      const token = (await loginRes.text()).match(/Auth=(.+)/)?.[1]?.trim();
      expect(token).toBeTruthy();

      const infoReq = new Request(`https://reader.example.com${prefix}/reader/api/0/user-info`, {
        headers: { Authorization: `GoogleLogin auth=${token}` },
      });
      const infoRes = await workerApp.fetch(infoReq, h.env, ctx);
      expect(infoRes.status).toBe(200);
      expect(await infoRes.json()).toMatchObject({ userId: 'u-plus' });
    }
  });
});
