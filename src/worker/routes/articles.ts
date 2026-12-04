import { Hono } from 'hono';
import type { AppContext } from '../env';
import { requireAuth } from '../auth';
import { enforceRateLimit } from '../security';
import { fetchAndExtractArticle } from '../article-extractor';
import {
  getArticleBodiesBatch,
  getArticleBody,
  mergeAndPutFullContent,
} from '../content-store';
import { buildFtsQuery } from '../search';
import { proxyFeedIconUrl } from './favicon';
import {
  MARK_UNREAD_MAX_AGE_MS,
  getArchiveCutoffMs,
  getPlanLimits,
  type Article,
} from '../../shared/types';
import {
  checkDailyExtractionLimit,
  planLimitResponse,
  recordDailyExtraction,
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

  const includeContent = c.req.query('includeContent') !== '0';

  const sql = `
    SELECT
      a.id, a.feed_id, a.url, a.title, a.author, a.summary,
      a.has_content, a.has_full_content, a.thumbnail_url, a.published_at,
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
      has_content: number;
      has_full_content: number;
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

  // Fetch tags and (when requested) R2 HTML bodies in parallel
  const tagsByArticle = new Map<string, Array<{ id: string; name: string; color: string }>>();
  const idsNeedingBody = includeContent
    ? pageRows.filter((r) => Boolean(r.has_content || r.has_full_content)).map((r) => r.id)
    : [];

  const [tagRes, bodiesById] = await Promise.all([
    pageRows.length > 0
      ? c.env.DB.prepare(
          `SELECT at.article_id, t.id, t.name, t.color
           FROM article_tags at
           JOIN tags t ON t.id = at.tag_id
           WHERE at.user_id = ? AND at.article_id IN (${pageRows.map(() => '?').join(',')})`
        )
          .bind(user.id, ...pageRows.map((r) => r.id))
          .all<{ article_id: string; id: string; name: string; color: string }>()
      : Promise.resolve({ results: [] as Array<{ article_id: string; id: string; name: string; color: string }> }),
    idsNeedingBody.length > 0
      ? getArticleBodiesBatch(c.env.CONTENT_BUCKET, idsNeedingBody)
      : Promise.resolve(new Map<string, { contentHtml: string; fullContentHtml: string | null }>()),
  ]);

  for (const tr of tagRes.results ?? []) {
    const list = tagsByArticle.get(tr.article_id) ?? [];
    list.push({ id: tr.id, name: tr.name, color: tr.color });
    tagsByArticle.set(tr.article_id, list);
  }

  const articles: Article[] = pageRows.map((r) => {
    const hasContent = Boolean(r.has_content);
    const hasFullContent = Boolean(r.has_full_content);
    const body = bodiesById.get(r.id);
    return {
      id: r.id,
      feedId: r.feed_id,
      feedTitle: r.feed_title,
      feedIconUrl: proxyFeedIconUrl(r.feed_id, r.feed_icon_url),
      feedSiteUrl: r.feed_site_url,
      folderId: r.folder_id,
      url: r.url,
      title: r.title,
      author: r.author,
      summary: r.summary || '',
      contentHtml: includeContent ? (body?.contentHtml || '') : '',
      fullContentHtml: includeContent ? (body?.fullContentHtml ?? null) : null,
      hasContent,
      hasFullContent,
      bodyLoaded: includeContent || (!hasContent && !hasFullContent),
      thumbnailUrl: r.thumbnail_url,
      publishedAt: r.published_at,
      isRead: Boolean(r.is_read),
      isStarred: Boolean(r.is_starred),
      isReadLater: Boolean(r.is_read_later),
      isMuted: Boolean(r.is_muted),
      tags: tagsByArticle.get(r.id) ?? [],
    };
  });

  const lastRow = pageRows[pageRows.length - 1];
  const nextCursor = hasMore && lastRow ? `${lastRow.published_at}:${lastRow.id}` : null;

  return c.json({ articles, hasMore, nextCursor });
});

/**
 * Clamps a client-provided mutation timestamp so skewed device clocks cannot
 * stamp writes into the future and permanently win LWW conflict resolution.
 */
export function resolveClientWriteTimestamp(rawClientTs: unknown, now = Date.now()): number {
  if (typeof rawClientTs === 'number' && Number.isFinite(rawClientTs) && rawClientTs > 0) {
    return Math.min(Math.floor(rawClientTs), now);
  }
  return now;
}

articleRoutes.get('/offline-bundle', async (c) => {
  const user = c.get('user');
  const limits = getPlanLimits(user.plan);
  if (!limits.allowOfflineReading) {
    return c.json(
      {
        error: 'Offline reading is available on Plus and Pro plans.',
        code: 'PLAN_LIMIT_REACHED',
        limitType: 'offline_reading',
        requiredPlan: 'plus',
      },
      403
    );
  }

  const now = Date.now();
  const archiveCutoff = getArchiveCutoffMs(user.plan, now);

  type RawArticleRow = {
    id: string;
    feed_id: string;
    feed_title: string;
    feed_icon_url: string | null;
    feed_site_url: string | null;
    folder_id: string | null;
    url: string;
    title: string;
    author: string | null;
    summary: string | null;
    has_content: number;
    has_full_content: number;
    thumbnail_url: string | null;
    published_at: number;
    is_read: number;
    is_starred: number;
    is_read_later: number;
    is_muted: number;
  };

  const unreadWhere = [`${EFFECTIVE_IS_READ_SQL} = 0`, 'COALESCE(ua.is_muted, 0) = 0'];
  const unreadBinds: unknown[] = [user.id, user.id];
  if (archiveCutoff !== null) {
    unreadWhere.push('a.published_at >= ?');
    unreadBinds.push(archiveCutoff);
  }
  unreadBinds.push(300);

  const savedSubJoin = limits.retainSavedAfterUnsubscribe
    ? 'LEFT JOIN subscriptions s ON s.feed_id = a.feed_id AND s.user_id = ?'
    : 'JOIN subscriptions s ON s.feed_id = a.feed_id AND s.user_id = ?';

  const [unreadRes, savedRes] = await Promise.all([
    c.env.DB.prepare(
      `SELECT
         a.id, a.feed_id,
         COALESCE(s.custom_title, f.title) AS feed_title,
         f.icon_url AS feed_icon_url,
         f.site_url AS feed_site_url,
         s.folder_id,
         a.url, a.title, a.author, a.summary, a.has_content, a.has_full_content, a.thumbnail_url, a.published_at,
         ${EFFECTIVE_IS_READ_SQL} AS is_read,
         COALESCE(ua.is_starred, 0) AS is_starred,
         COALESCE(ua.is_read_later, 0) AS is_read_later,
         COALESCE(ua.is_muted, 0) AS is_muted
       FROM articles a
       JOIN feeds f ON f.id = a.feed_id
       JOIN subscriptions s ON s.feed_id = a.feed_id AND s.user_id = ?
       LEFT JOIN user_articles ua ON ua.article_id = a.id AND ua.user_id = ?
       WHERE ${unreadWhere.join(' AND ')}
       ORDER BY a.published_at DESC
       LIMIT ?`
    )
      .bind(...unreadBinds)
      .all<RawArticleRow>(),
    c.env.DB.prepare(
      `SELECT
         a.id, a.feed_id,
         COALESCE(s.custom_title, f.title) AS feed_title,
         f.icon_url AS feed_icon_url,
         f.site_url AS feed_site_url,
         s.folder_id,
         a.url, a.title, a.author, a.summary, a.has_content, a.has_full_content, a.thumbnail_url, a.published_at,
         ${EFFECTIVE_IS_READ_SQL} AS is_read,
         COALESCE(ua.is_starred, 0) AS is_starred,
         COALESCE(ua.is_read_later, 0) AS is_read_later,
         COALESCE(ua.is_muted, 0) AS is_muted
       FROM articles a
       JOIN feeds f ON f.id = a.feed_id
       ${savedSubJoin}
       LEFT JOIN user_articles ua ON ua.article_id = a.id AND ua.user_id = ?
       WHERE COALESCE(ua.is_starred, 0) = 1 OR COALESCE(ua.is_read_later, 0) = 1
       ORDER BY a.published_at DESC
       LIMIT 200`
    )
      .bind(user.id, user.id)
      .all<RawArticleRow>(),
  ]);

  const seen = new Map<string, RawArticleRow>();
  for (const r of [...(unreadRes.results ?? []), ...(savedRes.results ?? [])]) {
    if (!seen.has(r.id)) seen.set(r.id, r);
  }
  const mergedRows = Array.from(seen.values());

  const tagsByArticle = new Map<string, Array<{ id: string; name: string; color: string }>>();
  for (let i = 0; i < mergedRows.length; i += 80) {
    const chunkIds = mergedRows.slice(i, i + 80).map((r) => r.id);
    const ph = chunkIds.map(() => '?').join(',');
    const { results: tagRows } = await c.env.DB.prepare(
      `SELECT at.article_id, t.id, t.name, t.color
       FROM article_tags at
       JOIN tags t ON t.id = at.tag_id
       WHERE at.user_id = ? AND at.article_id IN (${ph})`
    )
      .bind(user.id, ...chunkIds)
      .all<{ article_id: string; id: string; name: string; color: string }>();
    for (const tr of tagRows ?? []) {
      const list = tagsByArticle.get(tr.article_id) ?? [];
      list.push({ id: tr.id, name: tr.name, color: tr.color });
      tagsByArticle.set(tr.article_id, list);
    }
  }

  const bodiesById = await getArticleBodiesBatch(
    c.env.CONTENT_BUCKET,
    mergedRows.filter((r) => Boolean(r.has_content || r.has_full_content)).map((r) => r.id)
  );

  const articles: Article[] = mergedRows.map((r) => {
    const body = bodiesById.get(r.id);
    return {
      id: r.id,
      feedId: r.feed_id,
      feedTitle: r.feed_title,
      feedIconUrl: proxyFeedIconUrl(r.feed_id, r.feed_icon_url),
      feedSiteUrl: r.feed_site_url,
      folderId: r.folder_id,
      url: r.url,
      title: r.title,
      author: r.author,
      summary: r.summary ?? '',
      contentHtml: body?.contentHtml ?? '',
      fullContentHtml: body?.fullContentHtml ?? null,
      hasContent: Boolean(r.has_content),
      hasFullContent: Boolean(r.has_full_content),
      bodyLoaded: true,
      thumbnailUrl: r.thumbnail_url,
      publishedAt: r.published_at,
      isRead: Boolean(r.is_read),
      isStarred: Boolean(r.is_starred),
      isReadLater: Boolean(r.is_read_later),
      isMuted: Boolean(r.is_muted),
      tags: tagsByArticle.get(r.id) ?? [],
    };
  });

  return c.json({ articles, syncedAt: now });
});

articleRoutes.get('/unread-older-count', async (c) => {
  const user = c.get('user');
  const streamType = c.req.query('streamType') || 'all';
  const streamId = c.req.query('streamId') || '';
  const rawOlderThan = Number(c.req.query('olderThanMs'));
  const cutoffMs =
    Number.isFinite(rawOlderThan) && rawOlderThan > 0
      ? rawOlderThan
      : Date.now() - MARK_UNREAD_MAX_AGE_MS;

  const limits = getPlanLimits(user.plan);
  const archiveCutoff = getArchiveCutoffMs(user.plan);
  const isSavedStream = streamType === 'starred' || streamType === 'read_later' || streamType === 'tag';
  const useLeftSubJoin = isSavedStream && limits.retainSavedAfterUnsubscribe;

  if (!isSavedStream && archiveCutoff !== null && cutoffMs < archiveCutoff) {
    return c.json({ count: 0, cutoffMs });
  }

  const where: string[] = [
    `${EFFECTIVE_IS_READ_SQL} = 0`,
    'a.published_at <= ?',
  ];
  const binds: unknown[] = [user.id, user.id, cutoffMs];

  if (streamType === 'starred') {
    where.push('COALESCE(ua.is_starred, 0) = 1');
  } else if (streamType === 'read_later') {
    where.push('COALESCE(ua.is_read_later, 0) = 1');
  } else {
    where.push('COALESCE(ua.is_muted, 0) = 0');
  }

  if (!isSavedStream && archiveCutoff !== null) {
    where.push('a.published_at >= ?');
    binds.push(archiveCutoff);
  }

  if (streamType === 'folder' && streamId) {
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
  } else if (streamType === 'saved_search' && streamId) {
    const ss = await c.env.DB.prepare(
      'SELECT query FROM saved_searches WHERE id = ? AND user_id = ?'
    )
      .bind(streamId, user.id)
      .first<{ query: string }>();
    if (!ss) {
      return c.json({ count: 0, cutoffMs });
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

  const subJoin = useLeftSubJoin
    ? 'LEFT JOIN subscriptions s ON s.feed_id = a.feed_id AND s.user_id = ?'
    : 'JOIN subscriptions s ON s.feed_id = a.feed_id AND s.user_id = ?';

  const row = await c.env.DB.prepare(
    `SELECT COUNT(*) AS cnt
     FROM articles a
     JOIN feeds f ON f.id = a.feed_id
     ${subJoin}
     LEFT JOIN user_articles ua ON ua.article_id = a.id AND ua.user_id = ?
     WHERE ${where.join(' AND ')}`
  )
    .bind(...binds)
    .first<{ cnt: number }>();

  return c.json({ count: Number(row?.cnt || 0), cutoffMs });
});

articleRoutes.get('/:id', async (c) => {
  const user = c.get('user');
  const articleId = c.req.param('id');
  const limits = getPlanLimits(user.plan);

  const r = limits.retainSavedAfterUnsubscribe
    ? await c.env.DB.prepare(
        `SELECT
           a.id, a.feed_id, a.url, a.title, a.author, a.summary,
           a.has_content, a.has_full_content, a.thumbnail_url, a.published_at,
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
          has_content: number;
          has_full_content: number;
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
           a.id, a.feed_id, a.url, a.title, a.author, a.summary,
           a.has_content, a.has_full_content, a.thumbnail_url, a.published_at,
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
          has_content: number;
          has_full_content: number;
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

  const [tagRes, body] = await Promise.all([
    c.env.DB.prepare(
      `SELECT t.id, t.name, t.color
       FROM article_tags at
       JOIN tags t ON t.id = at.tag_id
       WHERE at.user_id = ? AND at.article_id = ?`
    )
      .bind(user.id, articleId)
      .all<{ id: string; name: string; color: string }>(),
    r.has_content || r.has_full_content
      ? getArticleBody(c.env.CONTENT_BUCKET, articleId)
      : Promise.resolve(null),
  ]);

  const article: Article = {
    id: r.id,
    feedId: r.feed_id,
    feedTitle: r.feed_title,
    feedIconUrl: proxyFeedIconUrl(r.feed_id, r.feed_icon_url),
    feedSiteUrl: r.feed_site_url,
    folderId: r.folder_id,
    url: r.url,
    title: r.title,
    author: r.author,
    summary: r.summary || '',
    contentHtml: body?.contentHtml || '',
    fullContentHtml: body?.fullContentHtml ?? null,
    hasContent: Boolean(r.has_content),
    hasFullContent: Boolean(r.has_full_content),
    bodyLoaded: true,
    thumbnailUrl: r.thumbnail_url,
    publishedAt: r.published_at,
    isRead: Boolean(r.is_read),
    isStarred: Boolean(r.is_starred),
    isReadLater: Boolean(r.is_read_later),
    isMuted: Boolean(r.is_muted),
    tags: tagRes.results ?? [],
  };

  return c.json({ article });
});

articleRoutes.post('/:id/read', async (c) => {
  const user = c.get('user');
  const articleId = c.req.param('id');
  const body = await c.req
    .json<{ isRead?: boolean; clientUpdatedAt?: number }>()
    .catch(() => ({} as { isRead?: boolean; clientUpdatedAt?: number }));
  const isRead = body.isRead !== false ? 1 : 0;
  const now = Date.now();
  const hasClientTs =
    typeof body.clientUpdatedAt === 'number' && Number.isFinite(body.clientUpdatedAt) && body.clientUpdatedAt > 0;
  const writeTs = resolveClientWriteTimestamp(body.clientUpdatedAt, now);

  if (isRead === 0 || hasClientTs) {
    const existing = await c.env.DB.prepare(
      `SELECT a.published_at, ${EFFECTIVE_IS_READ_SQL} AS is_read,
              COALESCE(ua.read_updated_at, ua.read_at, 0) AS last_read_updated_at
       FROM articles a
       LEFT JOIN subscriptions s ON s.feed_id = a.feed_id AND s.user_id = ?
       LEFT JOIN user_articles ua ON ua.article_id = a.id AND ua.user_id = ?
       WHERE a.id = ?`
    )
      .bind(user.id, user.id, articleId)
      .first<{ published_at: number; is_read: number; last_read_updated_at: number }>();

    if (!existing) {
      return c.json({ error: 'Article not found' }, 404);
    }

    if (hasClientTs && Number(existing.last_read_updated_at || 0) > writeTs) {
      return c.json({ ok: true, isRead: Boolean(existing.is_read), skippedStale: true });
    }

    if (isRead === 0 && Boolean(existing.is_read) && now - existing.published_at >= MARK_UNREAD_MAX_AGE_MS) {
      return c.json({ error: 'Articles 30 days or older cannot be marked unread.' }, 400);
    }
  }

  await c.env.DB.prepare(
    `INSERT INTO user_articles (user_id, article_id, is_read, read_at, read_updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id, article_id) DO UPDATE SET
       is_read = CASE WHEN COALESCE(user_articles.read_updated_at, user_articles.read_at, 0) <= excluded.read_updated_at THEN excluded.is_read ELSE user_articles.is_read END,
       read_at = CASE WHEN COALESCE(user_articles.read_updated_at, user_articles.read_at, 0) <= excluded.read_updated_at THEN (CASE WHEN excluded.is_read = 1 THEN excluded.read_at ELSE NULL END) ELSE user_articles.read_at END,
       read_updated_at = MAX(COALESCE(user_articles.read_updated_at, user_articles.read_at, 0), excluded.read_updated_at)`
  )
    .bind(user.id, articleId, isRead, isRead ? writeTs : null, writeTs)
    .run();

  return c.json({ ok: true, isRead: Boolean(isRead) });
});

articleRoutes.post('/:id/star', async (c) => {
  const user = c.get('user');
  const articleId = c.req.param('id');
  const body = await c.req
    .json<{ isStarred?: boolean; clientUpdatedAt?: number }>()
    .catch(() => ({} as { isStarred?: boolean; clientUpdatedAt?: number }));
  const isStarred = body.isStarred !== false ? 1 : 0;
  const now = Date.now();
  const hasClientTs =
    typeof body.clientUpdatedAt === 'number' && Number.isFinite(body.clientUpdatedAt) && body.clientUpdatedAt > 0;
  const writeTs = resolveClientWriteTimestamp(body.clientUpdatedAt, now);

  if (hasClientTs) {
    const existing = await c.env.DB.prepare(
      `SELECT is_starred, COALESCE(starred_updated_at, starred_at, 0) AS last_starred_updated_at
       FROM user_articles
       WHERE user_id = ? AND article_id = ?`
    )
      .bind(user.id, articleId)
      .first<{ is_starred: number; last_starred_updated_at: number }>();
    if (existing && Number(existing.last_starred_updated_at || 0) > writeTs) {
      return c.json({ ok: true, isStarred: Boolean(existing.is_starred), skippedStale: true });
    }
  }

  await c.env.DB.prepare(
    `INSERT INTO user_articles (user_id, article_id, is_read, is_starred, starred_at, starred_updated_at)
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
       ?,
       ?
     )
     ON CONFLICT(user_id, article_id) DO UPDATE SET
       is_starred = CASE WHEN COALESCE(user_articles.starred_updated_at, user_articles.starred_at, 0) <= excluded.starred_updated_at THEN excluded.is_starred ELSE user_articles.is_starred END,
       starred_at = CASE WHEN COALESCE(user_articles.starred_updated_at, user_articles.starred_at, 0) <= excluded.starred_updated_at THEN (CASE WHEN excluded.is_starred = 1 THEN excluded.starred_at ELSE NULL END) ELSE user_articles.starred_at END,
       starred_updated_at = MAX(COALESCE(user_articles.starred_updated_at, user_articles.starred_at, 0), excluded.starred_updated_at)`
  )
    .bind(user.id, articleId, user.id, articleId, isStarred, isStarred ? writeTs : null, writeTs)
    .run();

  return c.json({ ok: true, isStarred: Boolean(isStarred) });
});

articleRoutes.post('/:id/read-later', async (c) => {
  const user = c.get('user');
  const articleId = c.req.param('id');
  const body = await c.req
    .json<{ isReadLater?: boolean; clientUpdatedAt?: number }>()
    .catch(() => ({} as { isReadLater?: boolean; clientUpdatedAt?: number }));
  const isReadLater = body.isReadLater !== false ? 1 : 0;
  const now = Date.now();
  const hasClientTs =
    typeof body.clientUpdatedAt === 'number' && Number.isFinite(body.clientUpdatedAt) && body.clientUpdatedAt > 0;
  const writeTs = resolveClientWriteTimestamp(body.clientUpdatedAt, now);

  if (hasClientTs) {
    const existing = await c.env.DB.prepare(
      `SELECT is_read_later, COALESCE(read_later_updated_at, read_later_at, 0) AS last_read_later_updated_at
       FROM user_articles
       WHERE user_id = ? AND article_id = ?`
    )
      .bind(user.id, articleId)
      .first<{ is_read_later: number; last_read_later_updated_at: number }>();
    if (existing && Number(existing.last_read_later_updated_at || 0) > writeTs) {
      return c.json({ ok: true, isReadLater: Boolean(existing.is_read_later), skippedStale: true });
    }
  }

  await c.env.DB.prepare(
    `INSERT INTO user_articles (user_id, article_id, is_read, is_read_later, read_later_at, read_later_updated_at)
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
       ?,
       ?
     )
     ON CONFLICT(user_id, article_id) DO UPDATE SET
       is_read_later = CASE WHEN COALESCE(user_articles.read_later_updated_at, user_articles.read_later_at, 0) <= excluded.read_later_updated_at THEN excluded.is_read_later ELSE user_articles.is_read_later END,
       read_later_at = CASE WHEN COALESCE(user_articles.read_later_updated_at, user_articles.read_later_at, 0) <= excluded.read_later_updated_at THEN (CASE WHEN excluded.is_read_later = 1 THEN excluded.read_later_at ELSE NULL END) ELSE user_articles.read_later_at END,
       read_later_updated_at = MAX(COALESCE(user_articles.read_later_updated_at, user_articles.read_later_at, 0), excluded.read_later_updated_at)`
  )
    .bind(user.id, articleId, user.id, articleId, isReadLater, isReadLater ? writeTs : null, writeTs)
    .run();

  return c.json({ ok: true, isReadLater: Boolean(isReadLater) });
});

articleRoutes.post('/mark-batch-read', async (c) => {
  const user = c.get('user');
  const body = await c.req
    .json<{ articleIds?: string[]; isRead?: boolean; clientUpdatedAt?: number }>()
    .catch(() => ({} as { articleIds?: string[]; isRead?: boolean; clientUpdatedAt?: number }));
  const ids = (body.articleIds ?? []).slice(0, 500);
  if (ids.length === 0) return c.json({ ok: true, updated: 0 });

  const isRead = body.isRead !== false ? 1 : 0;
  const now = Date.now();
  const writeTs = resolveClientWriteTimestamp(body.clientUpdatedAt, now);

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
      `INSERT INTO user_articles (user_id, article_id, is_read, read_at, read_updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id, article_id) DO UPDATE SET
         is_read = CASE WHEN COALESCE(user_articles.read_updated_at, user_articles.read_at, 0) <= excluded.read_updated_at THEN excluded.is_read ELSE user_articles.is_read END,
         read_at = CASE WHEN COALESCE(user_articles.read_updated_at, user_articles.read_at, 0) <= excluded.read_updated_at THEN (CASE WHEN excluded.is_read = 1 THEN excluded.read_at ELSE NULL END) ELSE user_articles.read_at END,
         read_updated_at = MAX(COALESCE(user_articles.read_updated_at, user_articles.read_at, 0), excluded.read_updated_at)`
    ).bind(user.id, articleId, isRead, isRead ? writeTs : null, writeTs)
  );

  for (let i = 0; i < stmts.length; i += 80) {
    await c.env.DB.batch(stmts.slice(i, i + 80));
  }

  return c.json({ ok: true, updated: targetIds.length });
});

articleRoutes.post('/mark-all-read', async (c) => {
  const user = c.get('user');
  const body = await c.req
    .json<{ streamType?: string; streamId?: string; olderThanMs?: number; clientUpdatedAt?: number }>()
    .catch(
      () =>
        ({} as {
          streamType?: string;
          streamId?: string;
          olderThanMs?: number;
          clientUpdatedAt?: number;
        })
    );

  const streamType = body.streamType || 'all';
  const streamId = body.streamId || '';
  const now = Date.now();
  const writeTs = resolveClientWriteTimestamp(body.clientUpdatedAt, now);

  // For subscription-scoped streams (all, dashboard, folder, feed), advance the
  // O(1) marked_all_read_at watermark instead of inserting user_articles rows for every article.
  if (streamType === 'all' || streamType === 'dashboard' || streamType === 'folder' || streamType === 'feed') {
    const cutoff = body.olderThanMs !== undefined ? Math.min(body.olderThanMs, writeTs) : writeTs;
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
      //    whose read_updated_at is not newer than this mark-all-read's writeTs (LWW protection).
      c.env.DB.prepare(
        `UPDATE user_articles
         SET is_read = 1, read_at = COALESCE(read_at, ?), read_updated_at = MAX(COALESCE(read_updated_at, 0), ?)
         WHERE user_id = ?
           AND is_read = 0
           AND COALESCE(read_updated_at, 0) <= ?
           AND article_id IN (
             SELECT a.id
             FROM articles a
             JOIN subscriptions s ON s.feed_id = a.feed_id
             WHERE ${scopeWhere.join(' AND ')} AND a.published_at <= ?
           )`
      ).bind(writeTs, writeTs, user.id, writeTs, ...scopeBinds, cutoff),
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

articleRoutes.post('/:id/extract', async (c) => {
  const user = c.get('user');
  const rl = await enforceRateLimit({
    scope: 'articles:extract',
    key: user.id,
    maxRequests: 30,
    windowSec: 15 * 60,
    binding: c.env.RATE_LIMIT_API,
    kv: c.env.CACHE_KV,
  });
  if (!rl.allowed) {
    c.header('Retry-After', String(rl.retryAfterSec));
    return c.json({ error: 'Too many full-text extraction requests. Please try again shortly.' }, 429);
  }
  const articleId = c.req.param('id');

  const quota = await checkDailyExtractionLimit(c.env.DB, user);
  if (quota.violation) {
    return planLimitResponse(c, quota.violation);
  }

  const row = await c.env.DB.prepare('SELECT id, url, has_full_content FROM articles WHERE id = ?')
    .bind(articleId)
    .first<{ id: string; url: string; has_full_content: number }>();

  if (!row) return c.json({ error: 'Article not found' }, 404);
  if (!row.url || !/^https?:\/\//i.test(row.url)) {
    return c.json(
      { error: 'This newsletter issue already contains its full email content and has no external web link to extract.' },
      400
    );
  }

  const force = c.req.query('force') === '1';
  if (row.has_full_content && !force) {
    const existingBody = await getArticleBody(c.env.CONTENT_BUCKET, articleId);
    if (existingBody?.fullContentHtml) {
      const usedToday = quota.limit !== null ? await recordDailyExtraction(c.env.DB, user.id) : 0;
      return c.json({
        fullContentHtml: existingBody.fullContentHtml,
        cached: true,
        extractionsToday: usedToday,
        maxExtractionsPerDay: quota.limit,
      });
    }
  }

  try {
    const extracted = await fetchAndExtractArticle(row.url);
    const meta = await mergeAndPutFullContent(c.env.CONTENT_BUCKET, articleId, extracted);
    await c.env.DB.prepare(
      'UPDATE articles SET has_content = ?, has_full_content = 1, content_bytes = ? WHERE id = ?'
    )
      .bind(meta.hasContent ? 1 : 0, meta.bytes, articleId)
      .run();
    const usedToday = quota.limit !== null ? await recordDailyExtraction(c.env.DB, user.id) : 0;
    return c.json({
      fullContentHtml: extracted,
      cached: false,
      extractionsToday: usedToday,
      maxExtractionsPerDay: quota.limit,
    });
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : 'Failed to extract full article content.' },
      422
    );
  }
});
