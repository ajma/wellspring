import { Hono } from 'hono';
import type { AppContext } from '../env';
import { requireAuth } from '../auth';
import { fetchAndMobilizeUrl } from '../mobilizer';
import { buildFtsQuery } from '../search';
import {
  MARK_UNREAD_MAX_AGE_MS,
  getArchiveCutoffMs,
  getPlanLimits,
  type Article,
} from '../../shared/types';
import {
  checkDailyMobilizationLimit,
  planLimitResponse,
  recordDailyMobilization,
} from '../plan-guard';

export const articleRoutes = new Hono<AppContext>();

/**
 * Computes whether an article is effectively read for a user:
 * explicit user_articles.is_read takes precedence (allowing "keep unread" on older items),
 * otherwise falls back to the per-subscription marked_all_read_at watermark.
 */
export const EFFECTIVE_IS_READ_SQL =
  'COALESCE(ua.is_read, CASE WHEN s.marked_all_read_at IS NOT NULL AND a.published_at <= s.marked_all_read_at THEN 1 ELSE 0 END)';

articleRoutes.use('*', requireAuth);

articleRoutes.get('/', async (c) => {
  const user = c.get('user');
  const streamType = c.req.query('streamType') || 'all';
  const streamId = c.req.query('streamId') || '';
  const filter = c.req.query('filter') || 'unread'; // 'unread' | 'all'
  const sort = c.req.query('sort') || 'newest'; // 'newest' | 'oldest'
  const q = (c.req.query('q') || '').trim();
  const limit = Math.max(1, Math.min(100, Number(c.req.query('limit')) || 50));
  const cursorParam = (c.req.query('cursor') || '').trim();
  const offset = cursorParam ? 0 : Math.max(0, Number(c.req.query('offset')) || 0);

  const limits = getPlanLimits(user.plan);
  const archiveCutoff = getArchiveCutoffMs(user.plan);
  const isSavedStream = streamType === 'starred' || streamType === 'read_later' || streamType === 'tag';
  const useLeftSubJoin = isSavedStream && limits.retainSavedAfterUnsubscribe;

  const where: string[] = [];
  const binds: unknown[] = [user.id, user.id]; // 1st for subscriptions join, 2nd for user_articles join

  if (streamType === 'starred') {
    where.push('COALESCE(ua.is_starred, 0) = 1');
  } else if (streamType === 'read_later') {
    where.push('COALESCE(ua.is_read_later, 0) = 1');
  } else {
    where.push('COALESCE(ua.is_muted, 0) = 0');
    if (filter === 'unread' && streamType !== 'tag') {
      where.push(`${EFFECTIVE_IS_READ_SQL} = 0`);
    }
  }

  if (!isSavedStream && archiveCutoff !== null) {
    where.push('a.published_at >= ?');
    binds.push(archiveCutoff);
  }

  if (streamType === 'dashboard') {
    where.push('a.published_at >= ?');
    binds.push(Date.now() - 48 * 60 * 60 * 1000);
  } else if (streamType === 'folder' && streamId) {
    where.push('s.folder_id = ?');
    binds.push(streamId);
  } else if (streamType === 'feed' && streamId) {
    where.push('a.feed_id = ?');
    binds.push(streamId);
  } else if (streamType === 'tag' && streamId) {
    where.push(
      'EXISTS (SELECT 1 FROM article_tags at2 WHERE at2.article_id = a.id AND at2.user_id = ? AND at2.tag_id = ?)'
    );
    binds.push(user.id, streamId);
    if (filter === 'unread') {
      where.push(`${EFFECTIVE_IS_READ_SQL} = 0`);
    }
  } else if (streamType === 'saved_search' && streamId) {
    const ss = await c.env.DB.prepare(
      'SELECT query FROM saved_searches WHERE id = ? AND user_id = ?'
    )
      .bind(streamId, user.id)
      .first<{ query: string }>();
    if (!ss) {
      return c.json({ articles: [], hasMore: false, nextCursor: null });
    }
    const ftsQuery = buildFtsQuery(ss.query);
    const pattern = `%${ss.query.toLowerCase()}%`;
    if (ftsQuery) {
      where.push(
        '(a.rowid IN (SELECT rowid FROM articles_fts WHERE articles_fts MATCH ?) OR LOWER(COALESCE(s.custom_title, f.title)) LIKE ?)'
      );
      binds.push(ftsQuery, pattern);
    } else {
      where.push(
        '(LOWER(a.title) LIKE ? OR LOWER(COALESCE(a.summary, \'\')) LIKE ? OR LOWER(COALESCE(a.author, \'\')) LIKE ? OR LOWER(COALESCE(s.custom_title, f.title)) LIKE ?)'
      );
      binds.push(pattern, pattern, pattern, pattern);
    }
  }

  if (q) {
    const ftsQuery = buildFtsQuery(q);
    const pattern = `%${q.toLowerCase()}%`;
    if (ftsQuery) {
      where.push(
        '(a.rowid IN (SELECT rowid FROM articles_fts WHERE articles_fts MATCH ?) OR LOWER(COALESCE(s.custom_title, f.title)) LIKE ?)'
      );
      binds.push(ftsQuery, pattern);
    } else {
      where.push(
        '(LOWER(a.title) LIKE ? OR LOWER(COALESCE(a.summary, \'\')) LIKE ? OR LOWER(COALESCE(a.author, \'\')) LIKE ? OR LOWER(COALESCE(s.custom_title, f.title)) LIKE ?)'
      );
      binds.push(pattern, pattern, pattern, pattern);
    }
  }

  const orderDir = sort === 'oldest' ? 'ASC' : 'DESC';

  if (cursorParam) {
    const sepIdx = cursorParam.indexOf(':');
    if (sepIdx > 0) {
      const cursorPub = Number(cursorParam.slice(0, sepIdx));
      const cursorId = cursorParam.slice(sepIdx + 1);
      if (Number.isFinite(cursorPub) && cursorId) {
        const cmp = sort === 'oldest' ? '>' : '<';
        where.push(`(a.published_at ${cmp} ? OR (a.published_at = ? AND a.id ${cmp} ?))`);
        binds.push(cursorPub, cursorPub, cursorId);
      }
    }
  }

  const limitClause = offset > 0 ? 'LIMIT ? OFFSET ?' : 'LIMIT ?';
  const whereSql = where.length > 0 ? where.join(' AND ') : '1 = 1';
  const subJoinSql = useLeftSubJoin
    ? 'LEFT JOIN subscriptions s ON s.feed_id = a.feed_id AND s.user_id = ?'
    : 'JOIN subscriptions s ON s.feed_id = a.feed_id AND s.user_id = ?';

  const sql = `
    SELECT
      a.id, a.feed_id, a.url, a.title, a.author, a.summary, a.content_html,
      a.full_content_html, a.thumbnail_url, a.published_at,
      COALESCE(s.custom_title, f.title) AS feed_title,
      f.icon_url AS feed_icon_url,
      f.site_url AS feed_site_url,
      s.folder_id,
      ${EFFECTIVE_IS_READ_SQL} AS is_read,
      COALESCE(ua.is_starred, 0) AS is_starred,
      COALESCE(ua.is_read_later, 0) AS is_read_later,
      COALESCE(ua.is_muted, 0) AS is_muted
    FROM articles a
    ${subJoinSql}
    JOIN feeds f ON f.id = a.feed_id
    LEFT JOIN user_articles ua ON ua.article_id = a.id AND ua.user_id = ?
    WHERE ${whereSql}
    ORDER BY a.published_at ${orderDir}, a.id ${orderDir}
    ${limitClause}
  `;

  if (offset > 0) {
    binds.push(limit + 1, offset);
  } else {
    binds.push(limit + 1);
  }

  const { results: rows } = await c.env.DB.prepare(sql)
    .bind(...binds)
    .all<{
      id: string;
      feed_id: string;
      url: string;
      title: string;
      author: string | null;
      summary: string | null;
      content_html: string | null;
      full_content_html: string | null;
      thumbnail_url: string | null;
      published_at: number;
      feed_title: string;
      feed_icon_url: string | null;
      feed_site_url: string | null;
      folder_id: string | null;
      is_read: number;
      is_starred: number;
      is_read_later: number;
      is_muted: number;
    }>();

  const rawRows = rows ?? [];
  const hasMore = rawRows.length > limit;
  const pageRows = hasMore ? rawRows.slice(0, limit) : rawRows;

  // Fetch tags for these articles
  const tagsByArticle = new Map<string, Array<{ id: string; name: string; color: string }>>();
  if (pageRows.length > 0) {
    const placeholders = pageRows.map(() => '?').join(',');
    const { results: tagRows } = await c.env.DB.prepare(
      `SELECT at.article_id, t.id, t.name, t.color
       FROM article_tags at
       JOIN tags t ON t.id = at.tag_id
       WHERE at.user_id = ? AND at.article_id IN (${placeholders})`
    )
      .bind(user.id, ...pageRows.map((r) => r.id))
      .all<{ article_id: string; id: string; name: string; color: string }>();

    for (const tr of tagRows ?? []) {
      const list = tagsByArticle.get(tr.article_id) ?? [];
      list.push({ id: tr.id, name: tr.name, color: tr.color });
      tagsByArticle.set(tr.article_id, list);
    }
  }

  const articles: Article[] = pageRows.map((r) => ({
    id: r.id,
    feedId: r.feed_id,
    feedTitle: r.feed_title,
    feedIconUrl: r.feed_icon_url,
    feedSiteUrl: r.feed_site_url,
    folderId: r.folder_id,
    url: r.url,
    title: r.title,
    author: r.author,
    summary: r.summary || '',
    contentHtml: r.content_html || '',
    fullContentHtml: r.full_content_html,
    thumbnailUrl: r.thumbnail_url,
    publishedAt: r.published_at,
    isRead: Boolean(r.is_read),
    isStarred: Boolean(r.is_starred),
    isReadLater: Boolean(r.is_read_later),
    isMuted: Boolean(r.is_muted),
    tags: tagsByArticle.get(r.id) ?? [],
  }));

  const lastRow = pageRows[pageRows.length - 1];
  const nextCursor = hasMore && lastRow ? `${lastRow.published_at}:${lastRow.id}` : null;

  return c.json({ articles, hasMore, nextCursor });
});

articleRoutes.get('/:id', async (c) => {
  const user = c.get('user');
  const articleId = c.req.param('id');
  const limits = getPlanLimits(user.plan);

  const r = limits.retainSavedAfterUnsubscribe
    ? await c.env.DB.prepare(
        `SELECT
           a.id, a.feed_id, a.url, a.title, a.author, a.summary, a.content_html,
           a.full_content_html, a.thumbnail_url, a.published_at,
           COALESCE(s.custom_title, f.title) AS feed_title,
           f.icon_url AS feed_icon_url,
           f.site_url AS feed_site_url,
           s.folder_id,
           ${EFFECTIVE_IS_READ_SQL} AS is_read,
           COALESCE(ua.is_starred, 0) AS is_starred,
           COALESCE(ua.is_read_later, 0) AS is_read_later,
           COALESCE(ua.is_muted, 0) AS is_muted
         FROM articles a
         LEFT JOIN subscriptions s ON s.feed_id = a.feed_id AND s.user_id = ?
         JOIN feeds f ON f.id = a.feed_id
         LEFT JOIN user_articles ua ON ua.article_id = a.id AND ua.user_id = ?
         WHERE a.id = ?
           AND (
             s.id IS NOT NULL
             OR COALESCE(ua.is_starred, 0) = 1
             OR COALESCE(ua.is_read_later, 0) = 1
             OR EXISTS (SELECT 1 FROM article_tags at2 WHERE at2.article_id = a.id AND at2.user_id = ?)
           )`
      )
        .bind(user.id, user.id, articleId, user.id)
        .first<{
          id: string;
          feed_id: string;
          url: string;
          title: string;
          author: string | null;
          summary: string | null;
          content_html: string | null;
          full_content_html: string | null;
          thumbnail_url: string | null;
          published_at: number;
          feed_title: string;
          feed_icon_url: string | null;
          feed_site_url: string | null;
          folder_id: string | null;
          is_read: number;
          is_starred: number;
          is_read_later: number;
          is_muted: number;
        }>()
    : await c.env.DB.prepare(
        `SELECT
           a.id, a.feed_id, a.url, a.title, a.author, a.summary, a.content_html,
           a.full_content_html, a.thumbnail_url, a.published_at,
           COALESCE(s.custom_title, f.title) AS feed_title,
           f.icon_url AS feed_icon_url,
           f.site_url AS feed_site_url,
           s.folder_id,
           ${EFFECTIVE_IS_READ_SQL} AS is_read,
           COALESCE(ua.is_starred, 0) AS is_starred,
           COALESCE(ua.is_read_later, 0) AS is_read_later,
           COALESCE(ua.is_muted, 0) AS is_muted
         FROM articles a
         JOIN subscriptions s ON s.feed_id = a.feed_id AND s.user_id = ?
         JOIN feeds f ON f.id = a.feed_id
         LEFT JOIN user_articles ua ON ua.article_id = a.id AND ua.user_id = ?
         WHERE a.id = ?`
      )
        .bind(user.id, user.id, articleId)
        .first<{
          id: string;
          feed_id: string;
          url: string;
          title: string;
          author: string | null;
          summary: string | null;
          content_html: string | null;
          full_content_html: string | null;
          thumbnail_url: string | null;
          published_at: number;
          feed_title: string;
          feed_icon_url: string | null;
          feed_site_url: string | null;
          folder_id: string | null;
          is_read: number;
          is_starred: number;
          is_read_later: number;
          is_muted: number;
        }>();

  if (!r) return c.json({ error: 'Article not found' }, 404);

  const { results: tagRows } = await c.env.DB.prepare(
    `SELECT t.id, t.name, t.color
     FROM article_tags at
     JOIN tags t ON t.id = at.tag_id
     WHERE at.user_id = ? AND at.article_id = ?`
  )
    .bind(user.id, articleId)
    .all<{ id: string; name: string; color: string }>();

  const article: Article = {
    id: r.id,
    feedId: r.feed_id,
    feedTitle: r.feed_title,
    feedIconUrl: r.feed_icon_url,
    feedSiteUrl: r.feed_site_url,
    folderId: r.folder_id,
    url: r.url,
    title: r.title,
    author: r.author,
    summary: r.summary || '',
    contentHtml: r.content_html || '',
    fullContentHtml: r.full_content_html,
    thumbnailUrl: r.thumbnail_url,
    publishedAt: r.published_at,
    isRead: Boolean(r.is_read),
    isStarred: Boolean(r.is_starred),
    isReadLater: Boolean(r.is_read_later),
    isMuted: Boolean(r.is_muted),
    tags: tagRows ?? [],
  };

  return c.json({ article });
});

articleRoutes.post('/:id/read', async (c) => {
  const user = c.get('user');
  const articleId = c.req.param('id');
  const body = await c.req.json<{ isRead?: boolean }>().catch(() => ({} as { isRead?: boolean }));
  const isRead = body.isRead !== false ? 1 : 0;
  const now = Date.now();

  if (isRead === 0) {
    const existing = await c.env.DB.prepare(
      `SELECT a.published_at, ${EFFECTIVE_IS_READ_SQL} AS is_read
       FROM articles a
       LEFT JOIN subscriptions s ON s.feed_id = a.feed_id AND s.user_id = ?
       LEFT JOIN user_articles ua ON ua.article_id = a.id AND ua.user_id = ?
       WHERE a.id = ?`
    )
      .bind(user.id, user.id, articleId)
      .first<{ published_at: number; is_read: number }>();

    if (!existing) {
      return c.json({ error: 'Article not found' }, 404);
    }

    if (Boolean(existing.is_read) && now - existing.published_at >= MARK_UNREAD_MAX_AGE_MS) {
      return c.json({ error: 'Articles 30 days or older cannot be marked unread.' }, 400);
    }
  }

  await c.env.DB.prepare(
    `INSERT INTO user_articles (user_id, article_id, is_read, read_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id, article_id) DO UPDATE SET
       is_read = excluded.is_read,
       read_at = CASE WHEN excluded.is_read = 1 THEN excluded.read_at ELSE NULL END`
  )
    .bind(user.id, articleId, isRead, isRead ? now : null)
    .run();

  return c.json({ ok: true, isRead: Boolean(isRead) });
});

articleRoutes.post('/:id/star', async (c) => {
  const user = c.get('user');
  const articleId = c.req.param('id');
  const body = await c.req.json<{ isStarred?: boolean }>().catch(() => ({} as { isStarred?: boolean }));
  const isStarred = body.isStarred !== false ? 1 : 0;
  const now = Date.now();

  await c.env.DB.prepare(
    `INSERT INTO user_articles (user_id, article_id, is_read, is_starred, starred_at)
     VALUES (
       ?,
       ?,
       COALESCE(
         (SELECT CASE WHEN s.marked_all_read_at IS NOT NULL AND a.published_at <= s.marked_all_read_at THEN 1 ELSE 0 END
          FROM articles a
          JOIN subscriptions s ON s.feed_id = a.feed_id AND s.user_id = ?
          WHERE a.id = ?),
         0
       ),
       ?,
       ?
     )
     ON CONFLICT(user_id, article_id) DO UPDATE SET
       is_starred = excluded.is_starred,
       starred_at = CASE WHEN excluded.is_starred = 1 THEN excluded.starred_at ELSE NULL END`
  )
    .bind(user.id, articleId, user.id, articleId, isStarred, isStarred ? now : null)
    .run();

  return c.json({ ok: true, isStarred: Boolean(isStarred) });
});

articleRoutes.post('/:id/read-later', async (c) => {
  const user = c.get('user');
  const articleId = c.req.param('id');
  const body = await c.req.json<{ isReadLater?: boolean }>().catch(() => ({} as { isReadLater?: boolean }));
  const isReadLater = body.isReadLater !== false ? 1 : 0;
  const now = Date.now();

  await c.env.DB.prepare(
    `INSERT INTO user_articles (user_id, article_id, is_read, is_read_later, read_later_at)
     VALUES (
       ?,
       ?,
       COALESCE(
         (SELECT CASE WHEN s.marked_all_read_at IS NOT NULL AND a.published_at <= s.marked_all_read_at THEN 1 ELSE 0 END
          FROM articles a
          JOIN subscriptions s ON s.feed_id = a.feed_id AND s.user_id = ?
          WHERE a.id = ?),
         0
       ),
       ?,
       ?
     )
     ON CONFLICT(user_id, article_id) DO UPDATE SET
       is_read_later = excluded.is_read_later,
       read_later_at = CASE WHEN excluded.is_read_later = 1 THEN excluded.read_later_at ELSE NULL END`
  )
    .bind(user.id, articleId, user.id, articleId, isReadLater, isReadLater ? now : null)
    .run();

  return c.json({ ok: true, isReadLater: Boolean(isReadLater) });
});

articleRoutes.post('/mark-batch-read', async (c) => {
  const user = c.get('user');
  const body = await c.req.json<{ articleIds?: string[]; isRead?: boolean }>().catch(() => ({} as { articleIds?: string[]; isRead?: boolean }));
  const ids = (body.articleIds ?? []).slice(0, 500);
  if (ids.length === 0) return c.json({ ok: true, updated: 0 });

  const isRead = body.isRead !== false ? 1 : 0;
  const now = Date.now();

  let targetIds = ids;
  if (isRead === 0) {
    const minPublishedAt = now - MARK_UNREAD_MAX_AGE_MS;
    const allowed: string[] = [];
    // Chunk IN clauses cleanly to stay under D1's bind parameter limit
    for (let i = 0; i < ids.length; i += 80) {
      const chunk = ids.slice(i, i + 80);
      const placeholders = chunk.map(() => '?').join(',');
      const { results } = await c.env.DB.prepare(
        `SELECT a.id
         FROM articles a
         LEFT JOIN subscriptions s ON s.feed_id = a.feed_id AND s.user_id = ?
         LEFT JOIN user_articles ua ON ua.article_id = a.id AND ua.user_id = ?
         WHERE a.id IN (${placeholders})
           AND (${EFFECTIVE_IS_READ_SQL} = 0 OR a.published_at > ?)`
      )
        .bind(user.id, user.id, ...chunk, minPublishedAt)
        .all<{ id: string }>();
      for (const r of results ?? []) allowed.push(r.id);
    }
    targetIds = allowed;
    if (targetIds.length === 0) return c.json({ ok: true, updated: 0 });
  }

  const stmts = targetIds.map((articleId) =>
    c.env.DB.prepare(
      `INSERT INTO user_articles (user_id, article_id, is_read, read_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id, article_id) DO UPDATE SET
         is_read = excluded.is_read,
         read_at = CASE WHEN excluded.is_read = 1 THEN excluded.read_at ELSE NULL END`
    ).bind(user.id, articleId, isRead, isRead ? now : null)
  );

  for (let i = 0; i < stmts.length; i += 80) {
    await c.env.DB.batch(stmts.slice(i, i + 80));
  }

  return c.json({ ok: true, updated: targetIds.length });
});

articleRoutes.post('/mark-all-read', async (c) => {
  const user = c.get('user');
  const body = await c.req
    .json<{ streamType?: string; streamId?: string; olderThanMs?: number }>()
    .catch(() => ({} as { streamType?: string; streamId?: string; olderThanMs?: number }));

  const streamType = body.streamType || 'all';
  const streamId = body.streamId || '';
  const now = Date.now();

  // For subscription-scoped streams (all, dashboard, folder, feed), advance the
  // O(1) marked_all_read_at watermark instead of inserting user_articles rows for every article.
  if (streamType === 'all' || streamType === 'dashboard' || streamType === 'folder' || streamType === 'feed') {
    const cutoff = body.olderThanMs ?? now;
    const subWhere: string[] = ['user_id = ?'];
    const subBinds: unknown[] = [user.id];
    const scopeWhere: string[] = ['s.user_id = ?'];
    const scopeBinds: unknown[] = [user.id];

    if (streamType === 'folder' && streamId) {
      subWhere.push('folder_id = ?');
      subBinds.push(streamId);
      scopeWhere.push('s.folder_id = ?');
      scopeBinds.push(streamId);
    } else if (streamType === 'feed' && streamId) {
      subWhere.push('feed_id = ?');
      subBinds.push(streamId);
      scopeWhere.push('s.feed_id = ?');
      scopeBinds.push(streamId);
    }

    const [prevSubsRes, flippedRes, futureRes] = await Promise.all([
      c.env.DB.prepare(
        `SELECT id, marked_all_read_at FROM subscriptions WHERE ${subWhere.join(' AND ')}`
      )
        .bind(...subBinds)
        .all<{ id: string; marked_all_read_at: number | null }>(),
      c.env.DB.prepare(
        `SELECT article_id
         FROM user_articles
         WHERE user_id = ?
           AND is_read = 0
           AND article_id IN (
             SELECT a.id
             FROM articles a
             JOIN subscriptions s ON s.feed_id = a.feed_id
             WHERE ${scopeWhere.join(' AND ')} AND a.published_at <= ?
           )
         LIMIT 2000`
      )
        .bind(user.id, ...scopeBinds, cutoff)
        .all<{ article_id: string }>(),
      !body.olderThanMs
        ? c.env.DB.prepare(
            `SELECT a.id AS article_id
             FROM articles a
             JOIN subscriptions s ON s.feed_id = a.feed_id
             LEFT JOIN user_articles ua ON ua.article_id = a.id AND ua.user_id = ?
             WHERE ${scopeWhere.join(' AND ')} AND a.published_at > ? AND COALESCE(ua.is_read, 0) = 0
             LIMIT 500`
          )
            .bind(user.id, ...scopeBinds, now)
            .all<{ article_id: string }>()
        : Promise.resolve({ results: [] as Array<{ article_id: string }> }),
    ]);

    const stmts: D1PreparedStatement[] = [
      // 1. Advance the watermark on matching subscription(s)
      c.env.DB.prepare(
        `UPDATE subscriptions
         SET marked_all_read_at = MAX(COALESCE(marked_all_read_at, 0), ?)
         WHERE ${subWhere.join(' AND ')}`
      ).bind(cutoff, ...subBinds),
      // 2. Flip any existing explicit is_read = 0 overrides (e.g. "keep unread" or starred-while-unread)
      c.env.DB.prepare(
        `UPDATE user_articles
         SET is_read = 1, read_at = COALESCE(read_at, ?)
         WHERE user_id = ?
           AND is_read = 0
           AND article_id IN (
             SELECT a.id
             FROM articles a
             JOIN subscriptions s ON s.feed_id = a.feed_id
             WHERE ${scopeWhere.join(' AND ')} AND a.published_at <= ?
           )`
      ).bind(now, user.id, ...scopeBinds, cutoff),
    ];

    // 3. Cover rare future-dated RSS items (> now) without pushing the watermark into the future
    if (!body.olderThanMs) {
      stmts.push(
        c.env.DB.prepare(
          `INSERT INTO user_articles (user_id, article_id, is_read, read_at)
           SELECT ?, a.id, 1, ?
           FROM articles a
           JOIN subscriptions s ON s.feed_id = a.feed_id
           WHERE ${scopeWhere.join(' AND ')} AND a.published_at > ?
           ON CONFLICT(user_id, article_id) DO UPDATE SET
             is_read = 1,
             read_at = COALESCE(user_articles.read_at, excluded.read_at)`
        ).bind(user.id, now, ...scopeBinds, now)
      );
    }

    await c.env.DB.batch(stmts);

    const restoreUnreadIds = Array.from(
      new Set([
        ...(flippedRes.results ?? []).map((r) => r.article_id),
        ...(futureRes.results ?? []).map((r) => r.article_id),
      ])
    );

    return c.json({
      ok: true,
      undo: {
        kind: 'watermarks' as const,
        watermarks: (prevSubsRes.results ?? []).map((r) => ({
          subscriptionId: r.id,
          markedAllReadAt: r.marked_all_read_at,
        })),
        restoreUnreadIds,
      },
    });
  }

  // Scoped virtual streams (tag, starred, read_later, saved_search) operate on explicit subsets
  const where: string[] = ['s.user_id = ?'];
  const scopeBinds: unknown[] = [user.id];

  if (streamType === 'tag' && streamId) {
    where.push(
      'EXISTS (SELECT 1 FROM article_tags at2 WHERE at2.article_id = a.id AND at2.user_id = ? AND at2.tag_id = ?)'
    );
    scopeBinds.push(user.id, streamId);
  } else if (streamType === 'starred') {
    where.push(
      'EXISTS (SELECT 1 FROM user_articles ua2 WHERE ua2.article_id = a.id AND ua2.user_id = ? AND ua2.is_starred = 1)'
    );
    scopeBinds.push(user.id);
  } else if (streamType === 'read_later') {
    where.push(
      'EXISTS (SELECT 1 FROM user_articles ua2 WHERE ua2.article_id = a.id AND ua2.user_id = ? AND ua2.is_read_later = 1)'
    );
    scopeBinds.push(user.id);
  } else if (streamType === 'saved_search' && streamId) {
    const ss = await c.env.DB.prepare(
      'SELECT query FROM saved_searches WHERE id = ? AND user_id = ?'
    )
      .bind(streamId, user.id)
      .first<{ query: string }>();
    if (!ss) return c.json({ ok: true, undo: { kind: 'articles' as const, restoreUnreadIds: [] } });
    const ftsQuery = buildFtsQuery(ss.query);
    const pattern = `%${ss.query.toLowerCase()}%`;
    if (ftsQuery) {
      where.push(
        '(a.rowid IN (SELECT rowid FROM articles_fts WHERE articles_fts MATCH ?) OR LOWER(COALESCE(s.custom_title, f.title)) LIKE ?)'
      );
      scopeBinds.push(ftsQuery, pattern);
    } else {
      where.push(
        '(LOWER(a.title) LIKE ? OR LOWER(COALESCE(a.summary, \'\')) LIKE ? OR LOWER(COALESCE(a.author, \'\')) LIKE ? OR LOWER(COALESCE(s.custom_title, f.title)) LIKE ?)'
      );
      scopeBinds.push(pattern, pattern, pattern, pattern);
    }
  }

  if (body.olderThanMs) {
    where.push('a.published_at <= ?');
    scopeBinds.push(body.olderThanMs);
  }

  const prevUnreadRes = await c.env.DB.prepare(
    `SELECT a.id AS article_id
     FROM articles a
     JOIN subscriptions s ON s.feed_id = a.feed_id
     JOIN feeds f ON f.id = a.feed_id
     LEFT JOIN user_articles ua ON ua.article_id = a.id AND ua.user_id = ?
     WHERE ${where.join(' AND ')} AND ${EFFECTIVE_IS_READ_SQL} = 0
     LIMIT 2000`
  )
    .bind(user.id, ...scopeBinds)
    .all<{ article_id: string }>();

  await c.env.DB.prepare(
    `INSERT INTO user_articles (user_id, article_id, is_read, read_at)
     SELECT ?, a.id, 1, ?
     FROM articles a
     JOIN subscriptions s ON s.feed_id = a.feed_id
     JOIN feeds f ON f.id = a.feed_id
     WHERE ${where.join(' AND ')}
     ON CONFLICT(user_id, article_id) DO UPDATE SET
       is_read = 1,
       read_at = COALESCE(user_articles.read_at, excluded.read_at)`
  )
    .bind(user.id, now, ...scopeBinds)
    .run();

  return c.json({
    ok: true,
    undo: {
      kind: 'articles' as const,
      restoreUnreadIds: (prevUnreadRes.results ?? []).map((r) => r.article_id),
    },
  });
});

articleRoutes.post('/undo-mark-all-read', async (c) => {
  const user = c.get('user');
  const body = await c.req
    .json<{
      undo?:
        | {
            kind: 'watermarks';
            watermarks: Array<{ subscriptionId: string; markedAllReadAt: number | null }>;
            restoreUnreadIds: string[];
          }
        | {
            kind: 'articles';
            restoreUnreadIds: string[];
          };
    }>()
    .catch(() => ({} as { undo?: undefined }));

  const undo = body.undo;
  if (!undo || (undo.kind !== 'watermarks' && undo.kind !== 'articles')) {
    return c.json({ error: 'Invalid undo payload' }, 400);
  }

  const stmts: D1PreparedStatement[] = [];

  if (undo.kind === 'watermarks') {
    for (const w of (undo.watermarks ?? []).slice(0, 5000)) {
      stmts.push(
        c.env.DB.prepare(
          'UPDATE subscriptions SET marked_all_read_at = ? WHERE id = ? AND user_id = ?'
        ).bind(w.markedAllReadAt ?? null, w.subscriptionId, user.id)
      );
    }
  }

  for (const articleId of (undo.restoreUnreadIds ?? []).slice(0, 2000)) {
    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO user_articles (user_id, article_id, is_read, read_at)
         VALUES (?, ?, 0, NULL)
         ON CONFLICT(user_id, article_id) DO UPDATE SET
           is_read = 0,
           read_at = NULL`
      ).bind(user.id, articleId)
    );
  }

  for (let i = 0; i < stmts.length; i += 80) {
    await c.env.DB.batch(stmts.slice(i, i + 80));
  }

  return c.json({ ok: true, restoredStatements: stmts.length });
});

articleRoutes.post('/:id/tags', async (c) => {
  const user = c.get('user');
  const articleId = c.req.param('id');
  const body = await c.req.json<{ tagId?: string; action?: 'add' | 'remove' }>().catch(() => ({} as { tagId?: string; action?: 'add' | 'remove' }));
  if (!body.tagId) return c.json({ error: 'tagId is required' }, 400);

  if (body.action === 'remove') {
    await c.env.DB.prepare('DELETE FROM article_tags WHERE user_id = ? AND article_id = ? AND tag_id = ?')
      .bind(user.id, articleId, body.tagId)
      .run();
  } else {
    await c.env.DB.prepare(
      'INSERT OR IGNORE INTO article_tags (user_id, article_id, tag_id, created_at) VALUES (?, ?, ?, ?)'
    )
      .bind(user.id, articleId, body.tagId, Date.now())
      .run();
  }

  const { results: tags } = await c.env.DB.prepare(
    `SELECT t.id, t.name, t.color
     FROM article_tags at
     JOIN tags t ON t.id = at.tag_id
     WHERE at.user_id = ? AND at.article_id = ?`
  )
    .bind(user.id, articleId)
    .all<{ id: string; name: string; color: string }>();

  return c.json({ tags: tags ?? [] });
});

articleRoutes.post('/:id/mobilize', async (c) => {
  const user = c.get('user');
  const articleId = c.req.param('id');

  const quota = await checkDailyMobilizationLimit(c.env.DB, user);
  if (quota.violation) {
    return planLimitResponse(c, quota.violation);
  }

  const row = await c.env.DB.prepare('SELECT id, url, full_content_html FROM articles WHERE id = ?')
    .bind(articleId)
    .first<{ id: string; url: string; full_content_html: string | null }>();

  if (!row) return c.json({ error: 'Article not found' }, 404);

  const force = c.req.query('force') === '1';
  if (row.full_content_html && !force) {
    const usedToday = quota.limit !== null ? await recordDailyMobilization(c.env.DB, user.id) : 0;
    return c.json({
      fullContentHtml: row.full_content_html,
      cached: true,
      mobilizationsToday: usedToday,
      maxMobilizationsPerDay: quota.limit,
    });
  }

  try {
    const extracted = await fetchAndMobilizeUrl(row.url);
    await c.env.DB.prepare('UPDATE articles SET full_content_html = ? WHERE id = ?')
      .bind(extracted, articleId)
      .run();
    const usedToday = quota.limit !== null ? await recordDailyMobilization(c.env.DB, user.id) : 0;
    return c.json({
      fullContentHtml: extracted,
      cached: false,
      mobilizationsToday: usedToday,
      maxMobilizationsPerDay: quota.limit,
    });
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : 'Failed to extract full article content.' },
      422
    );
  }
});
