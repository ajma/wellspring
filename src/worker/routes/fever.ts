import { Hono, type Context } from 'hono';
import type { AppContext } from '../env';
import {
  MARK_UNREAD_MAX_AGE_MS,
  getArchiveCutoffMs,
  getPlanLimits,
  resolveEffectivePlan,
} from '../../shared/types';
import { EFFECTIVE_IS_READ_SQL } from './articles';
import { getArticleBodiesBatch } from '../content-store';

export const feverRoutes = new Hono<AppContext>();

const FEVER_API_VERSION = 3;

// Tiny 1x1 transparent PNG data URI fallback for feeds without inline icon data
const DEFAULT_FAVICON_DATA =
  'image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

async function extractFeverParams(c: Context<AppContext>): Promise<Record<string, string>> {
  const params: Record<string, string> = {};
  const url = new URL(c.req.url);
  url.searchParams.forEach((value, key) => {
    params[key] = value;
  });

  if (c.req.method === 'POST') {
    const contentType = (c.req.header('content-type') || '').toLowerCase();
    if (contentType.includes('application/x-www-form-urlencoded') || contentType.includes('multipart/form-data')) {
      try {
        const body = await c.req.parseBody();
        for (const [k, v] of Object.entries(body)) {
          if (typeof v === 'string') {
            params[k] = v;
          }
        }
      } catch {
        // Ignore malformed bodies
      }
    } else if (contentType.includes('application/json')) {
      try {
        const json = (await c.req.json()) as Record<string, unknown>;
        for (const [k, v] of Object.entries(json)) {
          if (typeof v === 'string' || typeof v === 'number') {
            params[k] = String(v);
          }
        }
      } catch {
        // Ignore
      }
    } else {
      // Some Fever clients send form-encoded bodies without a Content-Type header
      try {
        const text = await c.req.text();
        if (text && text.includes('=')) {
          const sp = new URLSearchParams(text);
          sp.forEach((value, key) => {
            params[key] = value;
          });
        }
      } catch {
        // Ignore
      }
    }
  }

  return params;
}

function hasParam(params: Record<string, string>, key: string): boolean {
  return Object.hasOwn(params, key);
}

async function handleFeverRequest(c: Context<AppContext>) {
  const params = await extractFeverParams(c);
  const apiKey = (params.api_key || '').trim().toLowerCase();
  const nowMs = Date.now();
  const nowSec = Math.floor(nowMs / 1000);

  if (!apiKey || !/^[0-9a-f]{32}$/.test(apiKey)) {
    return c.json({ api_version: FEVER_API_VERSION, auth: 0 });
  }

  const userRow = await c.env.DB.prepare(
    `SELECT id, email, plan, plan_status, plan_expires_at
     FROM users
     WHERE fever_api_key = ?`
  )
    .bind(apiKey)
    .first<{
      id: string;
      email: string;
      plan: string;
      plan_status: string;
      plan_expires_at: number | null;
    }>();

  if (!userRow) {
    return c.json({ api_version: FEVER_API_VERSION, auth: 0 });
  }

  const effectivePlan = resolveEffectivePlan(
    userRow.plan,
    userRow.plan_status,
    userRow.plan_expires_at,
    nowMs
  );
  const limits = getPlanLimits(effectivePlan);
  if (!limits.allowFeverApi) {
    return c.json({ api_version: FEVER_API_VERSION, auth: 0 });
  }

  const userId = userRow.id;
  const archiveCutoff = getArchiveCutoffMs(effectivePlan, nowMs);

  // Process write operations first (mark=item|feed|group)
  if (params.mark && params.as && params.id !== undefined) {
    const markTarget = params.mark;
    const markAs = params.as;
    const numericId = Number(params.id);

    if (Number.isFinite(numericId)) {
      if (markTarget === 'item' && numericId > 0) {
        const art = await c.env.DB.prepare(
          `SELECT a.id, a.published_at, ${EFFECTIVE_IS_READ_SQL} AS is_read
           FROM articles a
           LEFT JOIN subscriptions s ON s.feed_id = a.feed_id AND s.user_id = ?
           LEFT JOIN user_articles ua ON ua.article_id = a.id AND ua.user_id = ?
           WHERE a.rowid = ?`
        )
          .bind(userId, userId, numericId)
          .first<{ id: string; published_at: number; is_read: number }>();

        if (art) {
          if (markAs === 'read') {
            await c.env.DB.prepare(
              `INSERT INTO user_articles (user_id, article_id, is_read, read_at)
               VALUES (?, ?, 1, ?)
               ON CONFLICT(user_id, article_id) DO UPDATE SET
                 is_read = 1,
                 read_at = COALESCE(user_articles.read_at, excluded.read_at)`
            )
              .bind(userId, art.id, nowMs)
              .run();
          } else if (markAs === 'unread') {
            const lockedOldRead =
              Boolean(art.is_read) && nowMs - art.published_at >= MARK_UNREAD_MAX_AGE_MS;
            if (!lockedOldRead) {
              await c.env.DB.prepare(
                `INSERT INTO user_articles (user_id, article_id, is_read, read_at)
                 VALUES (?, ?, 0, NULL)
                 ON CONFLICT(user_id, article_id) DO UPDATE SET
                   is_read = 0,
                   read_at = NULL`
              )
                .bind(userId, art.id)
                .run();
            }
          } else if (markAs === 'saved' || markAs === 'unsaved') {
            const isStarred = markAs === 'saved' ? 1 : 0;
            await c.env.DB.prepare(
              `INSERT INTO user_articles (user_id, article_id, is_read, is_starred, starred_at)
               VALUES (?, ?, ?, ?, ?)
               ON CONFLICT(user_id, article_id) DO UPDATE SET
                 is_starred = excluded.is_starred,
                 starred_at = CASE WHEN excluded.is_starred = 1 THEN excluded.starred_at ELSE NULL END`
            )
              .bind(userId, art.id, art.is_read ? 1 : 0, isStarred, isStarred ? nowMs : null)
              .run();
          }
        }
      } else if (markTarget === 'feed' && markAs === 'read' && numericId > 0) {
        const beforeSec = Number(params.before);
        const cutoffMs = Number.isFinite(beforeSec) && beforeSec > 0 ? beforeSec * 1000 : nowMs;
        const feedRow = await c.env.DB.prepare('SELECT id FROM feeds WHERE rowid = ?')
          .bind(numericId)
          .first<{ id: string }>();
        if (feedRow) {
          await c.env.DB.batch([
            c.env.DB.prepare(
              `UPDATE subscriptions
               SET marked_all_read_at = MAX(COALESCE(marked_all_read_at, 0), ?)
               WHERE user_id = ? AND feed_id = ?`
            ).bind(cutoffMs, userId, feedRow.id),
            c.env.DB.prepare(
              `UPDATE user_articles
               SET is_read = 1, read_at = COALESCE(read_at, ?)
               WHERE user_id = ? AND is_read = 0
                 AND article_id IN (SELECT id FROM articles WHERE feed_id = ? AND published_at <= ?)`
            ).bind(nowMs, userId, feedRow.id, cutoffMs),
          ]);
        }
      } else if (markTarget === 'group' && markAs === 'read') {
        const beforeSec = Number(params.before);
        const cutoffMs = Number.isFinite(beforeSec) && beforeSec > 0 ? beforeSec * 1000 : nowMs;
        if (numericId === 0) {
          // Group 0 = All items in Fever API
          await c.env.DB.batch([
            c.env.DB.prepare(
              `UPDATE subscriptions
               SET marked_all_read_at = MAX(COALESCE(marked_all_read_at, 0), ?)
               WHERE user_id = ?`
            ).bind(cutoffMs, userId),
            c.env.DB.prepare(
              `UPDATE user_articles
               SET is_read = 1, read_at = COALESCE(read_at, ?)
               WHERE user_id = ? AND is_read = 0
                 AND article_id IN (
                   SELECT a.id FROM articles a
                   JOIN subscriptions s ON s.feed_id = a.feed_id AND s.user_id = ?
                   WHERE a.published_at <= ?
                 )`
            ).bind(nowMs, userId, userId, cutoffMs),
          ]);
        } else if (numericId > 0) {
          const folderRow = await c.env.DB.prepare(
            'SELECT id FROM folders WHERE rowid = ? AND user_id = ?'
          )
            .bind(numericId, userId)
            .first<{ id: string }>();
          if (folderRow) {
            await c.env.DB.batch([
              c.env.DB.prepare(
                `UPDATE subscriptions
                 SET marked_all_read_at = MAX(COALESCE(marked_all_read_at, 0), ?)
                 WHERE user_id = ? AND folder_id = ?`
              ).bind(cutoffMs, userId, folderRow.id),
              c.env.DB.prepare(
                `UPDATE user_articles
                 SET is_read = 1, read_at = COALESCE(read_at, ?)
                 WHERE user_id = ? AND is_read = 0
                   AND article_id IN (
                     SELECT a.id FROM articles a
                     JOIN subscriptions s ON s.feed_id = a.feed_id AND s.user_id = ?
                     WHERE s.folder_id = ? AND a.published_at <= ?
                   )`
              ).bind(nowMs, userId, userId, folderRow.id, cutoffMs),
            ]);
          }
        }
      }
    }
  }

  // Last refreshed timestamp (seconds)
  const lastRefreshRow = await c.env.DB.prepare(
    `SELECT MAX(f.last_fetched_at) AS max_fetched
     FROM subscriptions s
     JOIN feeds f ON f.id = s.feed_id
     WHERE s.user_id = ?`
  )
    .bind(userId)
    .first<{ max_fetched: number | null }>();

  const response: Record<string, unknown> = {
    api_version: FEVER_API_VERSION,
    auth: 1,
    last_refreshed_on_time: lastRefreshRow?.max_fetched
      ? Math.floor(lastRefreshRow.max_fetched / 1000)
      : nowSec,
  };

  const wantGroups = hasParam(params, 'groups');
  const wantFeeds = hasParam(params, 'feeds');

  if (wantGroups || wantFeeds) {
    const [foldersRes, subsRes] = await Promise.all([
      c.env.DB.prepare(
        `SELECT rowid, id, name
         FROM folders
         WHERE user_id = ?
         ORDER BY sort_order ASC, name ASC`
      )
        .bind(userId)
        .all<{ rowid: number; id: string; name: string }>(),
      c.env.DB.prepare(
        `SELECT
           f.rowid AS feed_rowid,
           s.folder_id,
           COALESCE(s.custom_title, f.title) AS title,
           f.url,
           COALESCE(f.site_url, f.url) AS site_url,
           f.last_fetched_at
         FROM subscriptions s
         JOIN feeds f ON f.id = s.feed_id
         WHERE s.user_id = ?
         ORDER BY s.sort_order ASC, title ASC`
      )
        .bind(userId)
        .all<{
          feed_rowid: number;
          folder_id: string | null;
          title: string;
          url: string;
          site_url: string;
          last_fetched_at: number | null;
        }>(),
    ]);

    const folderRowIdByUuid = new Map<string, number>();
    const groups = (foldersRes.results ?? []).map((f) => {
      folderRowIdByUuid.set(f.id, f.rowid);
      return { id: f.rowid, title: f.name };
    });

    const feedsByGroup = new Map<number, number[]>();
    const feeds = (subsRes.results ?? []).map((s) => {
      if (s.folder_id) {
        const gid = folderRowIdByUuid.get(s.folder_id);
        if (gid !== undefined) {
          const list = feedsByGroup.get(gid) ?? [];
          list.push(s.feed_rowid);
          feedsByGroup.set(gid, list);
        }
      }
      return {
        id: s.feed_rowid,
        favicon_id: s.feed_rowid,
        title: s.title,
        url: s.url,
        site_url: s.site_url,
        is_spark: 0,
        last_updated_on_time: s.last_fetched_at ? Math.floor(s.last_fetched_at / 1000) : 0,
      };
    });

    const feedsGroups = Array.from(feedsByGroup.entries()).map(([groupId, feedIds]) => ({
      group_id: groupId,
      feed_ids: feedIds.join(','),
    }));

    if (wantGroups) response.groups = groups;
    if (wantFeeds) response.feeds = feeds;
    response.feeds_groups = feedsGroups;
  }

  if (hasParam(params, 'favicons')) {
    const { results: subs } = await c.env.DB.prepare(
      `SELECT f.rowid AS feed_rowid
       FROM subscriptions s
       JOIN feeds f ON f.id = s.feed_id
       WHERE s.user_id = ?`
    )
      .bind(userId)
      .all<{ feed_rowid: number }>();

    response.favicons = (subs ?? []).map((s) => ({
      id: s.feed_rowid,
      data: DEFAULT_FAVICON_DATA,
    }));
  }

  if (hasParam(params, 'items')) {
    const where: string[] = ['COALESCE(ua.is_muted, 0) = 0'];
    const binds: unknown[] = [userId, userId];

    if (archiveCutoff !== null) {
      where.push('(a.published_at >= ? OR COALESCE(ua.is_starred, 0) = 1)');
      binds.push(archiveCutoff);
    }

    let orderClause = 'ORDER BY a.rowid DESC';

    if (params.with_ids) {
      const idList = params.with_ids
        .split(',')
        .map((v) => Number(v.trim()))
        .filter((n) => Number.isInteger(n) && n > 0)
        .slice(0, 50);
      if (idList.length === 0) {
        response.total_items = 0;
        response.items = [];
      } else {
        const placeholders = idList.map(() => '?').join(',');
        where.push(`a.rowid IN (${placeholders})`);
        binds.push(...idList);
      }
    } else if (params.since_id !== undefined) {
      const sinceId = Number(params.since_id);
      if (Number.isFinite(sinceId) && sinceId > 0) {
        where.push('a.rowid > ?');
        binds.push(sinceId);
        orderClause = 'ORDER BY a.rowid ASC';
      }
    } else if (params.max_id !== undefined) {
      const maxId = Number(params.max_id);
      if (Number.isFinite(maxId) && maxId > 0) {
        where.push('a.rowid < ?');
        binds.push(maxId);
        orderClause = 'ORDER BY a.rowid DESC';
      }
    }

    if (!Array.isArray(response.items)) {
      const [totalRow, itemsRes] = await Promise.all([
        c.env.DB.prepare(
          `SELECT COUNT(*) AS cnt
           FROM articles a
           JOIN subscriptions s ON s.feed_id = a.feed_id AND s.user_id = ?
           LEFT JOIN user_articles ua ON ua.article_id = a.id AND ua.user_id = ?
           WHERE COALESCE(ua.is_muted, 0) = 0
             ${archiveCutoff !== null ? 'AND (a.published_at >= ? OR COALESCE(ua.is_starred, 0) = 1)' : ''}`
        )
          .bind(...(archiveCutoff !== null ? [userId, userId, archiveCutoff] : [userId, userId]))
          .first<{ cnt: number }>(),
        c.env.DB.prepare(
          `SELECT
             a.id AS article_id,
             a.rowid AS item_rowid,
             f.rowid AS feed_rowid,
             a.title,
             COALESCE(a.author, '') AS author,
             COALESCE(a.summary, '') AS summary,
             a.has_content,
             a.has_full_content,
             a.url,
             COALESCE(ua.is_starred, 0) AS is_saved,
             ${EFFECTIVE_IS_READ_SQL} AS is_read,
             a.published_at
           FROM articles a
           JOIN subscriptions s ON s.feed_id = a.feed_id AND s.user_id = ?
           JOIN feeds f ON f.id = a.feed_id
           LEFT JOIN user_articles ua ON ua.article_id = a.id AND ua.user_id = ?
           WHERE ${where.join(' AND ')}
           ${orderClause}
           LIMIT 50`
        )
          .bind(...binds)
          .all<{
            article_id: string;
            item_rowid: number;
            feed_rowid: number;
            title: string;
            author: string;
            summary: string;
            has_content: number;
            has_full_content: number;
            url: string;
            is_saved: number;
            is_read: number;
            published_at: number;
          }>(),
      ]);

      const rawItems = itemsRes.results ?? [];
      const bodiesById = await getArticleBodiesBatch(
        c.env.CONTENT_BUCKET,
        rawItems.filter((item) => Boolean(item.has_content || item.has_full_content)).map((item) => item.article_id)
      );

      response.total_items = Number(totalRow?.cnt || 0);
      response.items = rawItems.map((item) => {
        const body = bodiesById.get(item.article_id);
        return {
          id: item.item_rowid,
          feed_id: item.feed_rowid,
          title: item.title,
          author: item.author,
          html: body?.fullContentHtml || body?.contentHtml || item.summary || '',
          url: item.url,
          is_saved: item.is_saved ? 1 : 0,
          is_read: item.is_read ? 1 : 0,
          created_on_time: Math.floor(item.published_at / 1000),
        };
      });
    }
  }

  if (hasParam(params, 'unread_item_ids')) {
    const binds: unknown[] =
      archiveCutoff !== null ? [userId, userId, archiveCutoff] : [userId, userId];
    const { results } = await c.env.DB.prepare(
      `SELECT a.rowid AS item_rowid
       FROM articles a
       JOIN subscriptions s ON s.feed_id = a.feed_id AND s.user_id = ?
       LEFT JOIN user_articles ua ON ua.article_id = a.id AND ua.user_id = ?
       WHERE ${EFFECTIVE_IS_READ_SQL} = 0
         AND COALESCE(ua.is_muted, 0) = 0
         ${archiveCutoff !== null ? 'AND a.published_at >= ?' : ''}
       ORDER BY a.rowid DESC
       LIMIT 10000`
    )
      .bind(...binds)
      .all<{ item_rowid: number }>();

    response.unread_item_ids = (results ?? []).map((r) => r.item_rowid).join(',');
  }

  if (hasParam(params, 'saved_item_ids')) {
    const { results } = await c.env.DB.prepare(
      limits.retainSavedAfterUnsubscribe
        ? `SELECT a.rowid AS item_rowid
           FROM user_articles ua
           JOIN articles a ON a.id = ua.article_id
           WHERE ua.user_id = ? AND ua.is_starred = 1
           ORDER BY a.rowid DESC
           LIMIT 10000`
        : `SELECT a.rowid AS item_rowid
           FROM user_articles ua
           JOIN articles a ON a.id = ua.article_id
           JOIN subscriptions s ON s.feed_id = a.feed_id AND s.user_id = ua.user_id
           WHERE ua.user_id = ? AND ua.is_starred = 1
           ORDER BY a.rowid DESC
           LIMIT 10000`
    )
      .bind(userId)
      .all<{ item_rowid: number }>();

    response.saved_item_ids = (results ?? []).map((r) => r.item_rowid).join(',');
  }

  if (hasParam(params, 'links')) {
    response.links = [];
  }

  return c.json(response);
}

feverRoutes.get('/', handleFeverRequest);
feverRoutes.post('/', handleFeverRequest);
feverRoutes.get('/*', handleFeverRequest);
feverRoutes.post('/*', handleFeverRequest);
