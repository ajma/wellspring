import { Hono } from 'hono';
import type { AppContext } from '../env';
import { isEmailInAdminAllowlist, requireAdmin } from '../auth';
import { refreshFeedById, refreshStaleFeedsForCron, runCronMaintenance } from '../feeds-service';
import {
  getUtcDateKey,
  normalizePlanStatus,
  normalizePlanTier,
  type PlanTier,
} from '../../shared/types';
import type { AdminFeedSummary, AdminOverview, AdminUserRow } from '../../shared/admin';

export const adminRoutes = new Hono<AppContext>();

adminRoutes.use('*', requireAdmin);

adminRoutes.get('/overview', async (c) => {
  const now = Date.now();
  const dayAgo = now - 24 * 60 * 60 * 1000;
  const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
  const monthAgo = now - 30 * 24 * 60 * 60 * 1000;
  const todayKey = getUtcDateKey(now);

  const [
    userStats,
    feedStats,
    articleStats,
    tableStats,
    failingRes,
    storageFeedsRes,
    popularFeedsRes,
  ] = await Promise.all([
    c.env.DB.prepare(
      `SELECT
         COUNT(*) AS total,
         COALESCE(SUM(CASE WHEN plan = 'free' THEN 1 ELSE 0 END), 0) AS free_cnt,
         COALESCE(SUM(CASE WHEN plan = 'plus' THEN 1 ELSE 0 END), 0) AS plus_cnt,
         COALESCE(SUM(CASE WHEN plan = 'pro' THEN 1 ELSE 0 END), 0) AS pro_cnt,
         COALESCE(SUM(CASE WHEN is_admin = 1 THEN 1 ELSE 0 END), 0) AS admins_cnt,
         COALESCE(SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END), 0) AS signups_7d,
         COALESCE(SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END), 0) AS signups_30d,
         (SELECT COUNT(*) FROM sessions WHERE expires_at > ?) AS active_sessions
       FROM users`
    )
      .bind(weekAgo, monthAgo, now)
      .first<{
        total: number;
        free_cnt: number;
        plus_cnt: number;
        pro_cnt: number;
        admins_cnt: number;
        signups_7d: number;
        signups_30d: number;
        active_sessions: number;
      }>(),
    c.env.DB.prepare(
      `SELECT
         COUNT(*) AS total,
         COALESCE(SUM(CASE WHEN EXISTS (SELECT 1 FROM subscriptions s WHERE s.feed_id = feeds.id) THEN 1 ELSE 0 END), 0) AS subscribed,
         COALESCE(SUM(CASE WHEN last_error IS NOT NULL THEN 1 ELSE 0 END), 0) AS failing,
         COALESCE(SUM(CASE WHEN last_fetched_at IS NULL THEN 1 ELSE 0 END), 0) AS unfetched
       FROM feeds`
    ).first<{
      total: number;
      subscribed: number;
      failing: number;
      unfetched: number;
    }>(),
    c.env.DB.prepare(
      `SELECT
         COUNT(*) AS total,
         COALESCE(SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END), 0) AS last_24h,
         COALESCE(SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END), 0) AS last_7d,
         COALESCE(SUM(CASE WHEN full_content_html IS NOT NULL THEN 1 ELSE 0 END), 0) AS mobilized,
         COALESCE(SUM(
           LENGTH(COALESCE(content_html, '')) +
           LENGTH(COALESCE(full_content_html, '')) +
           LENGTH(COALESCE(summary, '')) +
           LENGTH(title)
         ), 0) AS text_bytes,
         COALESCE((SELECT SUM(mobilizations_count) FROM user_daily_usage WHERE usage_date = ?), 0) AS mobilizations_today
       FROM articles`
    )
      .bind(dayAgo, weekAgo, todayKey)
      .first<{
        total: number;
        last_24h: number;
        last_7d: number;
        mobilized: number;
        text_bytes: number;
        mobilizations_today: number;
      }>(),
    c.env.DB.prepare(
      `SELECT
         (SELECT COUNT(*) FROM subscriptions) AS subscriptions,
         (SELECT COUNT(*) FROM folders) AS folders,
         (SELECT COUNT(*) FROM tags) AS tags,
         (SELECT COUNT(*) FROM rules) AS rules,
         (SELECT COUNT(*) FROM user_articles) AS user_articles,
         (SELECT COUNT(*) FROM article_tags) AS article_tags`
    ).first<{
      subscriptions: number;
      folders: number;
      tags: number;
      rules: number;
      user_articles: number;
      article_tags: number;
    }>(),
    c.env.DB.prepare(
      `SELECT
         f.id, f.title, f.url, f.last_fetched_at, f.last_error,
         (SELECT COUNT(*) FROM subscriptions s WHERE s.feed_id = f.id) AS subscriber_count,
         (SELECT COUNT(*) FROM articles a WHERE a.feed_id = f.id) AS article_count,
         0 AS text_bytes
       FROM feeds f
       WHERE f.last_error IS NOT NULL
       ORDER BY subscriber_count DESC, COALESCE(f.last_fetched_at, 0) DESC
       LIMIT 50`
    ).all<{
      id: string;
      title: string;
      url: string;
      last_fetched_at: number | null;
      last_error: string | null;
      subscriber_count: number;
      article_count: number;
      text_bytes: number;
    }>(),
    c.env.DB.prepare(
      `SELECT
         f.id, f.title, f.url, f.last_fetched_at, f.last_error,
         (SELECT COUNT(*) FROM subscriptions s WHERE s.feed_id = f.id) AS subscriber_count,
         COUNT(a.id) AS article_count,
         COALESCE(SUM(
           LENGTH(COALESCE(a.content_html, '')) +
           LENGTH(COALESCE(a.full_content_html, '')) +
           LENGTH(COALESCE(a.summary, '')) +
           LENGTH(a.title)
         ), 0) AS text_bytes
       FROM feeds f
       LEFT JOIN articles a ON a.feed_id = f.id
       GROUP BY f.id
       ORDER BY text_bytes DESC
       LIMIT 15`
    ).all<{
      id: string;
      title: string;
      url: string;
      last_fetched_at: number | null;
      last_error: string | null;
      subscriber_count: number;
      article_count: number;
      text_bytes: number;
    }>(),
    c.env.DB.prepare(
      `SELECT
         f.id, f.title, f.url, f.last_fetched_at, f.last_error,
         COUNT(s.id) AS subscriber_count,
         (SELECT COUNT(*) FROM articles a WHERE a.feed_id = f.id) AS article_count,
         0 AS text_bytes
       FROM feeds f
       LEFT JOIN subscriptions s ON s.feed_id = f.id
       GROUP BY f.id
       ORDER BY subscriber_count DESC, article_count DESC
       LIMIT 15`
    ).all<{
      id: string;
      title: string;
      url: string;
      last_fetched_at: number | null;
      last_error: string | null;
      subscriber_count: number;
      article_count: number;
      text_bytes: number;
    }>(),
  ]);

  const mapFeed = (r: {
    id: string;
    title: string;
    url: string;
    last_fetched_at: number | null;
    last_error: string | null;
    subscriber_count: number;
    article_count: number;
    text_bytes: number;
  }): AdminFeedSummary => ({
    id: r.id,
    title: r.title,
    url: r.url,
    subscriberCount: Number(r.subscriber_count || 0),
    articleCount: Number(r.article_count || 0),
    textBytes: Number(r.text_bytes || 0),
    lastFetchedAt: r.last_fetched_at,
    lastError: r.last_error,
  });

  const totalFeeds = Number(feedStats?.total || 0);
  const subscribedFeeds = Number(feedStats?.subscribed || 0);

  const overview: AdminOverview = {
    generatedAt: now,
    users: {
      total: Number(userStats?.total || 0),
      byPlan: {
        free: Number(userStats?.free_cnt || 0),
        plus: Number(userStats?.plus_cnt || 0),
        pro: Number(userStats?.pro_cnt || 0),
      },
      admins: Number(userStats?.admins_cnt || 0),
      signups7d: Number(userStats?.signups_7d || 0),
      signups30d: Number(userStats?.signups_30d || 0),
      activeSessions: Number(userStats?.active_sessions || 0),
    },
    feeds: {
      total: totalFeeds,
      subscribed: subscribedFeeds,
      failing: Number(feedStats?.failing || 0),
      unfetched: Number(feedStats?.unfetched || 0),
      unsubscribed: Math.max(0, totalFeeds - subscribedFeeds),
    },
    articles: {
      total: Number(articleStats?.total || 0),
      last24h: Number(articleStats?.last_24h || 0),
      last7d: Number(articleStats?.last_7d || 0),
      mobilized: Number(articleStats?.mobilized || 0),
      textBytes: Number(articleStats?.text_bytes || 0),
      mobilizationsToday: Number(articleStats?.mobilizations_today || 0),
    },
    tables: {
      subscriptions: Number(tableStats?.subscriptions || 0),
      folders: Number(tableStats?.folders || 0),
      tags: Number(tableStats?.tags || 0),
      rules: Number(tableStats?.rules || 0),
      userArticles: Number(tableStats?.user_articles || 0),
      articleTags: Number(tableStats?.article_tags || 0),
    },
    failingFeeds: (failingRes.results ?? []).map(mapFeed),
    topFeedsByStorage: (storageFeedsRes.results ?? []).map(mapFeed),
    topFeedsBySubscribers: (popularFeedsRes.results ?? []).map(mapFeed),
  };

  return c.json(overview);
});

adminRoutes.get('/users', async (c) => {
  const q = (c.req.query('q') || '').trim().toLowerCase();
  const planFilter = (c.req.query('plan') || '').trim().toLowerCase();
  const now = Date.now();
  const todayKey = getUtcDateKey(now);

  const where: string[] = [];
  const binds: unknown[] = [now, todayKey];

  if (q) {
    where.push('(LOWER(u.email) LIKE ? OR LOWER(u.username) LIKE ?)');
    const pattern = `%${q}%`;
    binds.push(pattern, pattern);
  }
  if (planFilter === 'free' || planFilter === 'plus' || planFilter === 'pro') {
    where.push('u.plan = ?');
    binds.push(planFilter);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const { results } = await c.env.DB.prepare(
    `SELECT
       u.id, u.email, u.username, u.is_admin, u.plan, u.plan_status, u.plan_expires_at, u.created_at,
       (SELECT COUNT(*) FROM subscriptions s WHERE s.user_id = u.id) AS feeds_count,
       (SELECT COUNT(*) FROM folders fl WHERE fl.user_id = u.id) AS folders_count,
       (SELECT COUNT(*) FROM tags t WHERE t.user_id = u.id) AS tags_count,
       (SELECT COUNT(*) FROM rules r WHERE r.user_id = u.id) AS rules_count,
       (SELECT COUNT(*) FROM user_articles ua WHERE ua.user_id = u.id AND ua.is_starred = 1) AS starred_count,
       (SELECT COUNT(*) FROM sessions se WHERE se.user_id = u.id AND se.expires_at > ?) AS active_sessions,
       COALESCE((SELECT du.mobilizations_count FROM user_daily_usage du WHERE du.user_id = u.id AND du.usage_date = ?), 0) AS mobilizations_today
     FROM users u
     ${whereSql}
     ORDER BY u.created_at DESC
     LIMIT 200`
  )
    .bind(...binds)
    .all<{
      id: string;
      email: string;
      username: string;
      is_admin: number;
      plan: string;
      plan_status: string;
      plan_expires_at: number | null;
      created_at: number;
      feeds_count: number;
      folders_count: number;
      tags_count: number;
      rules_count: number;
      starred_count: number;
      active_sessions: number;
      mobilizations_today: number;
    }>();

  const users: AdminUserRow[] = (results ?? []).map((r) => ({
    id: r.id,
    email: r.email,
    username: r.username,
    isAdmin: Boolean(r.is_admin) || isEmailInAdminAllowlist(r.email, c.env.ADMIN_EMAILS),
    plan: normalizePlanTier(r.plan),
    planStatus: normalizePlanStatus(r.plan_status),
    planExpiresAt: r.plan_expires_at,
    createdAt: r.created_at,
    feedsCount: Number(r.feeds_count || 0),
    foldersCount: Number(r.folders_count || 0),
    tagsCount: Number(r.tags_count || 0),
    rulesCount: Number(r.rules_count || 0),
    starredCount: Number(r.starred_count || 0),
    activeSessions: Number(r.active_sessions || 0),
    mobilizationsToday: Number(r.mobilizations_today || 0),
  }));

  return c.json({ users });
});

adminRoutes.patch('/users/:id', async (c) => {
  const actor = c.get('user');
  const targetId = c.req.param('id');
  const body = await c.req
    .json<{ plan?: PlanTier; planStatus?: string; isAdmin?: boolean }>()
    .catch(() => ({} as { plan?: PlanTier; planStatus?: string; isAdmin?: boolean }));

  const existing = await c.env.DB.prepare('SELECT id, email, is_admin FROM users WHERE id = ?')
    .bind(targetId)
    .first<{ id: string; email: string; is_admin: number }>();

  if (!existing) {
    return c.json({ error: 'User not found' }, 404);
  }

  if (targetId === actor.id && body.isAdmin === false) {
    return c.json({ error: 'You cannot remove your own admin access.' }, 400);
  }

  const sets: string[] = [];
  const binds: unknown[] = [];

  if (body.plan !== undefined) {
    sets.push('plan = ?');
    binds.push(normalizePlanTier(body.plan));
    if (body.planStatus === undefined) {
      sets.push('plan_status = ?');
      binds.push('active');
      sets.push('plan_expires_at = NULL');
    }
  }
  if (body.planStatus !== undefined) {
    sets.push('plan_status = ?');
    binds.push(normalizePlanStatus(body.planStatus));
  }
  if (typeof body.isAdmin === 'boolean') {
    sets.push('is_admin = ?');
    binds.push(body.isAdmin ? 1 : 0);
  }

  if (sets.length > 0) {
    binds.push(targetId);
    await c.env.DB.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`)
      .bind(...binds)
      .run();
  }

  return c.json({ ok: true });
});

adminRoutes.post('/users/:id/revoke-sessions', async (c) => {
  const targetId = c.req.param('id');
  await c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(targetId).run();
  return c.json({ ok: true });
});

adminRoutes.delete('/users/:id', async (c) => {
  const actor = c.get('user');
  const targetId = c.req.param('id');
  if (targetId === actor.id) {
    return c.json({ error: 'You cannot delete your own admin account.' }, 400);
  }
  await c.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(targetId).run();
  return c.json({ ok: true });
});

adminRoutes.post('/feeds/:id/refresh', async (c) => {
  const feedId = c.req.param('id');
  try {
    const result = await refreshFeedById(c.env.DB, feedId, true);
    return c.json({ result });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : 'Feed refresh failed' }, 404);
  }
});

adminRoutes.post('/maintenance/cron', async (c) => {
  await Promise.all([refreshStaleFeedsForCron(c.env.DB, 25), runCronMaintenance(c.env.DB)]);
  return c.json({ ok: true });
});

adminRoutes.post('/maintenance/sessions', async (c) => {
  await runCronMaintenance(c.env.DB);
  return c.json({ ok: true });
});
