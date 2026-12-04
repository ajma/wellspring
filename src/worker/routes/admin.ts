import { Hono } from 'hono';
import type { AppContext } from '../env';
import { generateId, isEmailInAdminAllowlist, requireAdmin } from '../auth';
import { refreshFeedById, refreshStaleFeedsForCron, runCronMaintenance } from '../feeds-service';
import {
  getUtcDateKey,
  normalizePlanStatus,
  normalizePlanTier,
  resolveEffectivePlan,
  type PlanTier,
} from '../../shared/types';
import {
  MAX_AUDIT_NOTE_LENGTH,
  PLAN_ANNUAL_PRICES_USD,
  normalizeDiscountPercent,
  type AdminAuditAction,
  type AdminAuditLogEntry,
  type AdminAuditNote,
  type AdminAuditTargetType,
  type AdminFeedSummary,
  type AdminOverview,
  type AdminUserRow,
  type SupportAttachment,
  type SupportMatchedUser,
  type SupportMessageItem,
  type SupportTicketStatus,
  type SupportTicketSummary,
} from '../../shared/admin';
import {
  APP_CONFIG_REGISTRY,
  getConfigDefinition,
  parseStoredConfigValue,
  validateConfigValue,
  type AdminConfigItem,
} from '../../shared/config';
import { TELEMETRY_RAW_RETENTION_DAYS, type AdminTelemetryOverview } from '../../shared/telemetry';
import { buildAdminCostsReport } from '../../shared/costs';
import { computeArticlePopularityScore, getUtcDayString } from '../telemetry';
import { CACHE_KEYS, kvDelete } from '../cache';
import { sendSupportReplyEmail } from '../email';
import { buildReplySubject, ingestInboundEmail, parseMessageIdList } from '../support';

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
    backedOffRes,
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
         COALESCE(SUM(CASE WHEN last_fetched_at IS NULL THEN 1 ELSE 0 END), 0) AS unfetched,
         COALESCE(SUM(CASE WHEN last_error IS NULL AND consecutive_unchanged >= 2 AND EXISTS (SELECT 1 FROM subscriptions s WHERE s.feed_id = feeds.id) THEN 1 ELSE 0 END), 0) AS backed_off,
         COALESCE(SUM(CASE WHEN EXISTS (SELECT 1 FROM subscriptions s WHERE s.feed_id = feeds.id) AND (last_fetched_at IS NULL OR next_fetch_at IS NULL OR next_fetch_at <= ?) THEN 1 ELSE 0 END), 0) AS due_now
       FROM feeds`
    )
      .bind(now)
      .first<{
        total: number;
        subscribed: number;
        failing: number;
        unfetched: number;
        backed_off: number;
        due_now: number;
      }>(),
    c.env.DB.prepare(
      `SELECT
         COUNT(*) AS total,
         COALESCE(SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END), 0) AS last_24h,
         COALESCE(SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END), 0) AS last_7d,
         COALESCE(SUM(CASE WHEN has_full_content = 1 THEN 1 ELSE 0 END), 0) AS extracted,
         COALESCE(SUM(
           COALESCE(content_bytes, 0) +
           LENGTH(COALESCE(summary, '')) +
           LENGTH(title)
         ), 0) AS text_bytes,
         COALESCE((SELECT SUM(extractions_count) FROM user_daily_usage WHERE usage_date = ?), 0) AS extractions_today
       FROM articles`
    )
      .bind(dayAgo, weekAgo, todayKey)
      .first<{
        total: number;
        last_24h: number;
        last_7d: number;
        extracted: number;
        text_bytes: number;
        extractions_today: number;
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
         f.consecutive_unchanged, f.consecutive_errors, f.last_article_at, f.next_fetch_at,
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
      consecutive_unchanged: number;
      consecutive_errors: number;
      last_article_at: number | null;
      next_fetch_at: number | null;
      subscriber_count: number;
      article_count: number;
      text_bytes: number;
    }>(),
    c.env.DB.prepare(
      `SELECT
         f.id, f.title, f.url, f.last_fetched_at, f.last_error,
         f.consecutive_unchanged, f.consecutive_errors, f.last_article_at, f.next_fetch_at,
         COUNT(s.id) AS subscriber_count,
         (SELECT COUNT(*) FROM articles a WHERE a.feed_id = f.id) AS article_count,
         0 AS text_bytes
       FROM feeds f
       JOIN subscriptions s ON s.feed_id = f.id
       WHERE f.last_error IS NULL AND (f.consecutive_unchanged >= 1 OR f.next_fetch_at IS NOT NULL)
       GROUP BY f.id
       ORDER BY COALESCE(f.next_fetch_at, 0) DESC, f.consecutive_unchanged DESC
       LIMIT 15`
    ).all<{
      id: string;
      title: string;
      url: string;
      last_fetched_at: number | null;
      last_error: string | null;
      consecutive_unchanged: number;
      consecutive_errors: number;
      last_article_at: number | null;
      next_fetch_at: number | null;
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
           COALESCE(a.content_bytes, 0) +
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
    consecutive_unchanged?: number;
    consecutive_errors?: number;
    last_article_at?: number | null;
    next_fetch_at?: number | null;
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
    consecutiveUnchanged: Number(r.consecutive_unchanged || 0),
    consecutiveErrors: Number(r.consecutive_errors || 0),
    lastArticleAt: r.last_article_at ?? null,
    nextFetchAt: r.next_fetch_at ?? null,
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
      backedOff: Number(feedStats?.backed_off || 0),
      dueNow: Number(feedStats?.due_now || 0),
    },
    articles: {
      total: Number(articleStats?.total || 0),
      last24h: Number(articleStats?.last_24h || 0),
      last7d: Number(articleStats?.last_7d || 0),
      extracted: Number(articleStats?.extracted || 0),
      textBytes: Number(articleStats?.text_bytes || 0),
      extractionsToday: Number(articleStats?.extractions_today || 0),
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
    backedOffFeeds: (backedOffRes.results ?? []).map(mapFeed),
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
       u.id, u.email, u.username, u.is_admin, u.plan, u.plan_status, u.plan_expires_at, u.discount_percent, u.created_at,
       COALESCE(u.last_login_at, (SELECT MAX(se2.created_at) FROM sessions se2 WHERE se2.user_id = u.id)) AS last_login_at,
       u.last_active_at,
       (SELECT COUNT(*) FROM subscriptions s WHERE s.user_id = u.id) AS feeds_count,
       (SELECT COUNT(*) FROM folders fl WHERE fl.user_id = u.id) AS folders_count,
       (SELECT COUNT(*) FROM tags t WHERE t.user_id = u.id) AS tags_count,
       (SELECT COUNT(*) FROM rules r WHERE r.user_id = u.id) AS rules_count,
       (SELECT COUNT(*) FROM user_articles ua WHERE ua.user_id = u.id AND ua.is_starred = 1) AS starred_count,
       (SELECT COUNT(*) FROM sessions se WHERE se.user_id = u.id AND se.expires_at > ?) AS active_sessions,
       COALESCE((SELECT du.extractions_count FROM user_daily_usage du WHERE du.user_id = u.id AND du.usage_date = ?), 0) AS extractions_today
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
      discount_percent: number | null;
      created_at: number;
      last_login_at: number | null;
      last_active_at: number | null;
      feeds_count: number;
      folders_count: number;
      tags_count: number;
      rules_count: number;
      starred_count: number;
      active_sessions: number;
      extractions_today: number;
    }>();

  const users: AdminUserRow[] = (results ?? []).map((r) => ({
    id: r.id,
    email: r.email,
    username: r.username,
    isAdmin: Boolean(r.is_admin) || isEmailInAdminAllowlist(r.email, c.env.ADMIN_EMAILS),
    plan: normalizePlanTier(r.plan),
    planStatus: normalizePlanStatus(r.plan_status),
    planExpiresAt: r.plan_expires_at,
    discountPercent: normalizeDiscountPercent(r.discount_percent),
    createdAt: r.created_at,
    lastLoginAt: r.last_login_at !== null && r.last_login_at !== undefined ? Number(r.last_login_at) : null,
    lastActiveAt: r.last_active_at !== null && r.last_active_at !== undefined ? Number(r.last_active_at) : null,
    feedsCount: Number(r.feeds_count || 0),
    foldersCount: Number(r.folders_count || 0),
    tagsCount: Number(r.tags_count || 0),
    rulesCount: Number(r.rules_count || 0),
    starredCount: Number(r.starred_count || 0),
    activeSessions: Number(r.active_sessions || 0),
    extractionsToday: Number(r.extractions_today || 0),
  }));

  return c.json({ users });
});

async function recordAdminAudit(
  db: D1Database,
  entry: {
    actor: { id: string; email: string };
    action: AdminAuditAction;
    targetType: AdminAuditTargetType;
    targetId?: string | null;
    targetLabel?: string | null;
    summary: string;
    details?: Record<string, unknown>;
    note?: string | null;
  }
): Promise<string> {
  const id = generateId();
  const now = Date.now();
  await db
    .prepare(
      `INSERT INTO admin_audit_logs
         (id, actor_user_id, actor_email, action, target_type, target_id, target_label, summary, details_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      entry.actor.id,
      entry.actor.email,
      entry.action,
      entry.targetType,
      entry.targetId ?? null,
      entry.targetLabel ?? null,
      entry.summary,
      JSON.stringify(entry.details ?? {}),
      now
    )
    .run();

  const trimmedNote = entry.note?.trim();
  if (trimmedNote) {
    await db
      .prepare(
        `INSERT INTO admin_audit_notes (id, audit_log_id, author_user_id, author_email, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .bind(generateId(), id, entry.actor.id, entry.actor.email, trimmedNote, now)
      .run();
  }

  return id;
}

adminRoutes.patch('/users/:id', async (c) => {
  const actor = c.get('user');
  const targetId = c.req.param('id');
  const body = await c.req
    .json<{
      plan?: PlanTier;
      planStatus?: string;
      isAdmin?: boolean;
      discountPercent?: number;
      justification?: string;
    }>()
    .catch(
      () =>
        ({} as {
          plan?: PlanTier;
          planStatus?: string;
          isAdmin?: boolean;
          discountPercent?: number;
          justification?: string;
        })
    );

  const existing = await c.env.DB.prepare(
    'SELECT id, email, username, is_admin, plan, plan_status, discount_percent FROM users WHERE id = ?'
  )
    .bind(targetId)
    .first<{
      id: string;
      email: string;
      username?: string;
      is_admin: number;
      plan?: string;
      plan_status?: string;
      discount_percent?: number | null;
    }>();

  if (!existing) {
    return c.json({ error: 'User not found' }, 404);
  }

  if (targetId === actor.id && body.isAdmin === false) {
    return c.json({ error: 'You cannot remove your own admin access.' }, 400);
  }

  if (body.discountPercent !== undefined) {
    if (
      typeof body.discountPercent !== 'number' ||
      !Number.isFinite(body.discountPercent) ||
      body.discountPercent < 0 ||
      body.discountPercent > 100
    ) {
      return c.json({ error: 'Discount percentage must be a number between 0 and 100.' }, 400);
    }
  }

  let justificationText: string | null = null;
  if (body.justification !== undefined) {
    const trimmed = typeof body.justification === 'string' ? body.justification.trim() : '';
    if (!trimmed) {
      return c.json({ error: 'Justification cannot be empty.' }, 400);
    }
    if (trimmed.length > MAX_AUDIT_NOTE_LENGTH) {
      return c.json({ error: `Justification must be ${MAX_AUDIT_NOTE_LENGTH} characters or fewer.` }, 400);
    }
    justificationText = trimmed;
  }

  const sets: string[] = [];
  const binds: unknown[] = [];
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  const changedKinds: string[] = [];

  if (body.plan !== undefined) {
    const nextPlan = normalizePlanTier(body.plan);
    const prevPlan = normalizePlanTier(existing.plan);
    sets.push('plan = ?');
    binds.push(nextPlan);
    if (body.planStatus === undefined) {
      sets.push('plan_status = ?');
      binds.push('active');
      sets.push('plan_expires_at = NULL');
    }
    if (nextPlan !== prevPlan) {
      changes.plan = { from: prevPlan, to: nextPlan };
      changedKinds.push('plan');
    }
  }
  if (body.planStatus !== undefined) {
    const nextStatus = normalizePlanStatus(body.planStatus);
    const prevStatus = normalizePlanStatus(existing.plan_status);
    sets.push('plan_status = ?');
    binds.push(nextStatus);
    if (nextStatus !== prevStatus) {
      changes.planStatus = { from: prevStatus, to: nextStatus };
      changedKinds.push('planStatus');
    }
  }
  if (typeof body.isAdmin === 'boolean') {
    const prevAdmin = Boolean(existing.is_admin);
    sets.push('is_admin = ?');
    binds.push(body.isAdmin ? 1 : 0);
    if (body.isAdmin !== prevAdmin) {
      changes.isAdmin = { from: prevAdmin, to: body.isAdmin };
      changedKinds.push('isAdmin');
    }
  }
  if (body.discountPercent !== undefined) {
    const nextDiscount = normalizeDiscountPercent(body.discountPercent);
    const prevDiscount = normalizeDiscountPercent(existing.discount_percent);
    sets.push('discount_percent = ?');
    binds.push(nextDiscount);
    if (nextDiscount !== prevDiscount) {
      changes.discountPercent = { from: prevDiscount, to: nextDiscount };
      changedKinds.push('discountPercent');
    }
  }

  if (sets.length > 0) {
    binds.push(targetId);
    await c.env.DB.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`)
      .bind(...binds)
      .run();

    let action: AdminAuditAction = 'user.updated';
    let summary = `Updated user ${existing.email}`;
    if (changedKinds.length === 1) {
      if (changedKinds[0] === 'plan') {
        action = 'user.plan_updated';
        summary = `Changed plan ${String(changes.plan.from).toUpperCase()} → ${String(changes.plan.to).toUpperCase()} for ${existing.email}`;
      } else if (changedKinds[0] === 'discountPercent') {
        action = 'user.discount_updated';
        summary = `Set discount ${changes.discountPercent.from}% → ${changes.discountPercent.to}% for ${existing.email}`;
      } else if (changedKinds[0] === 'isAdmin') {
        action = 'user.admin_updated';
        summary = changes.isAdmin.to
          ? `Granted admin access to ${existing.email}`
          : `Revoked admin access from ${existing.email}`;
      }
    } else if (changedKinds.length > 1) {
      summary = `Updated ${changedKinds.join(', ')} for ${existing.email}`;
    }

    await recordAdminAudit(c.env.OPS_DB, {
      actor,
      action,
      targetType: 'user',
      targetId,
      targetLabel: existing.email,
      summary,
      details: changes,
      note: justificationText,
    });
  }

  return c.json({ ok: true });
});

adminRoutes.post('/users/:id/revoke-sessions', async (c) => {
  const actor = c.get('user');
  const targetId = c.req.param('id');
  const target = await c.env.DB.prepare('SELECT id, email FROM users WHERE id = ?')
    .bind(targetId)
    .first<{ id: string; email: string }>();
  const delRes = await c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(targetId).run();
  const revokedCount = Number(delRes.meta?.changes ?? 0);
  await recordAdminAudit(c.env.OPS_DB, {
    actor,
    action: 'user.sessions_revoked',
    targetType: 'user',
    targetId,
    targetLabel: target?.email ?? targetId,
    summary: `Revoked ${revokedCount} active session${revokedCount === 1 ? '' : 's'} for ${target?.email ?? targetId}`,
    details: { revokedCount },
  });
  return c.json({ ok: true });
});

adminRoutes.delete('/users/:id', async (c) => {
  const actor = c.get('user');
  const targetId = c.req.param('id');
  if (targetId === actor.id) {
    return c.json({ error: 'You cannot delete your own admin account.' }, 400);
  }
  const target = await c.env.DB.prepare('SELECT id, email, username, plan, discount_percent FROM users WHERE id = ?')
    .bind(targetId)
    .first<{ id: string; email: string; username: string; plan: string; discount_percent: number | null }>();
  if (!target) {
    return c.json({ error: 'User not found' }, 404);
  }
  await c.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(targetId).run();
  await recordAdminAudit(c.env.OPS_DB, {
    actor,
    action: 'user.deleted',
    targetType: 'user',
    targetId,
    targetLabel: target.email,
    summary: `Deleted user ${target.email} (${normalizePlanTier(target.plan).toUpperCase()})`,
    details: {
      email: target.email,
      username: target.username,
      plan: normalizePlanTier(target.plan),
      discountPercent: normalizeDiscountPercent(target.discount_percent),
    },
  });
  return c.json({ ok: true });
});

adminRoutes.post('/feeds/:id/refresh', async (c) => {
  const actor = c.get('user');
  const feedId = c.req.param('id');
  try {
    const result = await refreshFeedById(c.env.DB, feedId, {
      force: true,
      contentBucket: c.env.CONTENT_BUCKET,
    });
    await recordAdminAudit(c.env.OPS_DB, {
      actor,
      action: 'feed.force_refreshed',
      targetType: 'feed',
      targetId: feedId,
      targetLabel: result.title || result.url,
      summary: result.error
        ? `Force-refreshed "${result.title}" (error: ${result.error})`
        : `Force-refreshed "${result.title}" (+${result.newArticlesCount} new)`,
      details: {
        url: result.url,
        newArticlesCount: result.newArticlesCount,
        notModified: Boolean(result.notModified),
        ...(result.error ? { error: result.error } : {}),
      },
    });
    return c.json({ result });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : 'Feed refresh failed' }, 404);
  }
});

adminRoutes.post('/maintenance/cron', async (c) => {
  const actor = c.get('user');
  await Promise.all([
    refreshStaleFeedsForCron(c.env.DB, 25, c.env.CONTENT_BUCKET),
    runCronMaintenance(c.env.DB),
  ]);
  await recordAdminAudit(c.env.OPS_DB, {
    actor,
    action: 'maintenance.cron_run',
    targetType: 'system',
    targetLabel: 'Background Cron',
    summary: 'Triggered manual cron feed refresh batch (25) & session cleanup',
    details: { batchSize: 25 },
  });
  return c.json({ ok: true });
});

adminRoutes.post('/maintenance/sessions', async (c) => {
  const actor = c.get('user');
  await runCronMaintenance(c.env.DB);
  await recordAdminAudit(c.env.OPS_DB, {
    actor,
    action: 'maintenance.sessions_pruned',
    targetType: 'system',
    targetLabel: 'Session Cleanup',
    summary: 'Pruned expired sessions & stale daily usage counters',
    details: {},
  });
  return c.json({ ok: true });
});

adminRoutes.get('/audit', async (c) => {
  const q = (c.req.query('q') || '').trim().toLowerCase();
  const targetType = (c.req.query('targetType') || '').trim().toLowerCase();
  const limit = Math.max(1, Math.min(200, Number(c.req.query('limit')) || 100));

  const where: string[] = [];
  const binds: unknown[] = [];

  if (targetType === 'user' || targetType === 'feed' || targetType === 'system' || targetType === 'config') {
    where.push('target_type = ?');
    binds.push(targetType);
  }
  if (q) {
    const pattern = `%${q}%`;
    where.push(
      '(LOWER(summary) LIKE ? OR LOWER(actor_email) LIKE ? OR LOWER(COALESCE(target_label, \'\')) LIKE ? OR LOWER(action) LIKE ?)'
    );
    binds.push(pattern, pattern, pattern, pattern);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  binds.push(limit);

  const { results } = await c.env.OPS_DB.prepare(
    `SELECT id, actor_user_id, actor_email, action, target_type, target_id, target_label, summary, details_json, created_at
     FROM admin_audit_logs
     ${whereSql}
     ORDER BY created_at DESC
     LIMIT ?`
  )
    .bind(...binds)
    .all<{
      id: string;
      actor_user_id: string;
      actor_email: string;
      action: string;
      target_type: AdminAuditTargetType;
      target_id: string | null;
      target_label: string | null;
      summary: string;
      details_json: string;
      created_at: number;
    }>();

  const rows = results ?? [];
  const notesByLogId = new Map<string, AdminAuditNote[]>();

  if (rows.length > 0) {
    // Chunk IDs to stay well below D1's 100-bind-parameter limit per statement
    const CHUNK_SIZE = 80;
    for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
      const chunkIds = rows.slice(i, i + CHUNK_SIZE).map((r) => r.id);
      const placeholders = chunkIds.map(() => '?').join(',');
      const noteRes = await c.env.OPS_DB.prepare(
        `SELECT id, audit_log_id, author_user_id, author_email, note, created_at
         FROM admin_audit_notes
         WHERE audit_log_id IN (${placeholders})
         ORDER BY created_at ASC`
      )
        .bind(...chunkIds)
        .all<{
          id: string;
          audit_log_id: string;
          author_user_id: string;
          author_email: string;
          note: string;
          created_at: number;
        }>();
      for (const n of noteRes.results ?? []) {
        const list = notesByLogId.get(n.audit_log_id) ?? [];
        list.push({
          id: n.id,
          auditLogId: n.audit_log_id,
          authorUserId: n.author_user_id,
          authorEmail: n.author_email,
          note: n.note,
          createdAt: n.created_at,
        });
        notesByLogId.set(n.audit_log_id, list);
      }
    }
  }

  const entries: AdminAuditLogEntry[] = rows.map((r) => {
    let details: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(r.details_json || '{}');
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        details = parsed as Record<string, unknown>;
      }
    } catch {
      details = {};
    }
    return {
      id: r.id,
      actorUserId: r.actor_user_id,
      actorEmail: r.actor_email,
      action: r.action,
      targetType: r.target_type,
      targetId: r.target_id,
      targetLabel: r.target_label,
      summary: r.summary,
      details,
      createdAt: r.created_at,
      notes: notesByLogId.get(r.id) ?? [],
    };
  });

  return c.json({ entries });
});

adminRoutes.post('/audit/:id/notes', async (c) => {
  const actor = c.get('user');
  const auditLogId = c.req.param('id');
  const body = await c.req.json<{ note?: unknown }>().catch(() => ({} as { note?: unknown }));

  const noteText = typeof body.note === 'string' ? body.note.trim() : '';
  if (!noteText) {
    return c.json({ error: 'Note text is required' }, 400);
  }
  if (noteText.length > MAX_AUDIT_NOTE_LENGTH) {
    return c.json({ error: `Note must be ${MAX_AUDIT_NOTE_LENGTH} characters or fewer` }, 400);
  }

  const existing = await c.env.OPS_DB.prepare('SELECT id FROM admin_audit_logs WHERE id = ?')
    .bind(auditLogId)
    .first<{ id: string }>();
  if (!existing) {
    return c.json({ error: 'Audit trail entry not found' }, 404);
  }

  const id = generateId();
  const createdAt = Date.now();
  await c.env.OPS_DB.prepare(
    `INSERT INTO admin_audit_notes (id, audit_log_id, author_user_id, author_email, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  )
    .bind(id, auditLogId, actor.id, actor.email, noteText, createdAt)
    .run();

  const note: AdminAuditNote = {
    id,
    auditLogId,
    authorUserId: actor.id,
    authorEmail: actor.email,
    note: noteText,
    createdAt,
  };

  return c.json({ note }, 201);
});

adminRoutes.get('/config', async (c) => {
  const { results } = await c.env.OPS_DB.prepare(
    'SELECT key, value_json, updated_by_email, updated_at FROM app_config'
  ).all<{
    key: string;
    value_json: string;
    updated_by_email: string | null;
    updated_at: number;
  }>();

  const overrides = new Map<
    string,
    { value_json: string; updated_by_email: string | null; updated_at: number }
  >();
  for (const row of results ?? []) {
    overrides.set(row.key, row);
  }

  const items: AdminConfigItem[] = APP_CONFIG_REGISTRY.map((def) => {
    const row = overrides.get(def.key);
    const value = row ? parseStoredConfigValue(def, row.value_json) : def.defaultValue;
    return {
      key: def.key,
      type: def.type,
      label: def.label,
      description: def.description,
      category: def.category,
      defaultValue: def.defaultValue,
      value,
      isOverridden: Boolean(row),
      min: 'min' in def ? def.min : undefined,
      max: 'max' in def ? def.max : undefined,
      maxLength: 'maxLength' in def ? def.maxLength : undefined,
      updatedAt: row?.updated_at ?? null,
      updatedByEmail: row?.updated_by_email ?? null,
    };
  });

  return c.json({ items });
});

adminRoutes.patch('/config/:key', async (c) => {
  const actor = c.get('user');
  const key = decodeURIComponent(c.req.param('key'));
  const def = getConfigDefinition(key);
  if (!def) {
    return c.json({ error: `Unknown config key: ${key}` }, 404);
  }

  const body = await c.req
    .json<{ value?: unknown; reset?: boolean }>()
    .catch(() => ({} as { value?: unknown; reset?: boolean }));

  const existingRow = await c.env.OPS_DB.prepare(
    'SELECT value_json, updated_by_email, updated_at FROM app_config WHERE key = ?'
  )
    .bind(key)
    .first<{ value_json: string; updated_by_email: string | null; updated_at: number }>();

  const prevValue = existingRow ? parseStoredConfigValue(def, existingRow.value_json) : def.defaultValue;

  if (body.reset === true) {
    await c.env.OPS_DB.prepare('DELETE FROM app_config WHERE key = ?').bind(key).run();
    await kvDelete(c.env.CACHE_KV, CACHE_KEYS.appConfig);

    if (existingRow) {
      await recordAdminAudit(c.env.OPS_DB, {
        actor,
        action: 'config.reset',
        targetType: 'config',
        targetId: key,
        targetLabel: key,
        summary: `Reset config ${key} to default (${JSON.stringify(def.defaultValue)})`,
        details: { value: { from: prevValue, to: def.defaultValue } },
      });
    }

    const item: AdminConfigItem = {
      key: def.key,
      type: def.type,
      label: def.label,
      description: def.description,
      category: def.category,
      defaultValue: def.defaultValue,
      value: def.defaultValue,
      isOverridden: false,
      min: def.min,
      max: def.max,
      maxLength: def.maxLength,
      updatedAt: null,
      updatedByEmail: null,
    };
    return c.json({ item });
  }

  const validation = validateConfigValue(def, body.value);
  if (!validation.ok) {
    return c.json({ error: validation.error }, 400);
  }

  const nextValue = validation.value;
  const now = Date.now();

  if (nextValue === def.defaultValue) {
    await c.env.OPS_DB.prepare('DELETE FROM app_config WHERE key = ?').bind(key).run();
    await kvDelete(c.env.CACHE_KV, CACHE_KEYS.appConfig);
    if (prevValue !== nextValue || existingRow) {
      await recordAdminAudit(c.env.OPS_DB, {
        actor,
        action: 'config.reset',
        targetType: 'config',
        targetId: key,
        targetLabel: key,
        summary: `Reset config ${key} to default (${JSON.stringify(def.defaultValue)})`,
        details: { value: { from: prevValue, to: nextValue } },
      });
    }
    const item: AdminConfigItem = {
      key: def.key,
      type: def.type,
      label: def.label,
      description: def.description,
      category: def.category,
      defaultValue: def.defaultValue,
      value: def.defaultValue,
      isOverridden: false,
      min: def.min,
      max: def.max,
      maxLength: def.maxLength,
      updatedAt: null,
      updatedByEmail: null,
    };
    return c.json({ item });
  }

  await c.env.OPS_DB.prepare(
    `INSERT INTO app_config (key, value_json, updated_by_user_id, updated_by_email, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       value_json = excluded.value_json,
       updated_by_user_id = excluded.updated_by_user_id,
       updated_by_email = excluded.updated_by_email,
       updated_at = excluded.updated_at`
  )
    .bind(key, JSON.stringify(nextValue), actor.id, actor.email, now)
    .run();
  await kvDelete(c.env.CACHE_KV, CACHE_KEYS.appConfig);

  if (prevValue !== nextValue) {
    await recordAdminAudit(c.env.OPS_DB, {
      actor,
      action: 'config.updated',
      targetType: 'config',
      targetId: key,
      targetLabel: key,
      summary: `Updated config ${key}: ${JSON.stringify(prevValue)} → ${JSON.stringify(nextValue)}`,
      details: { value: { from: prevValue, to: nextValue } },
    });
  }

  const item: AdminConfigItem = {
    key: def.key,
    type: def.type,
    label: def.label,
    description: def.description,
    category: def.category,
    defaultValue: def.defaultValue,
    value: nextValue,
    isOverridden: true,
    min: def.min,
    max: def.max,
    maxLength: def.maxLength,
    updatedAt: now,
    updatedByEmail: actor.email,
  };
  return c.json({ item });
});

adminRoutes.get('/telemetry', async (c) => {
  const now = Date.now();
  const cutoff24h = now - 24 * 3_600_000;
  const cutoff7d = now - 7 * 86_400_000;
  const cutoff30d = now - 30 * 86_400_000;
  const day7 = getUtcDayString(cutoff7d);
  const day30 = getUtcDayString(cutoff30d);

  if (!c.env.ANALYTICS_DB) {
    const empty: AdminTelemetryOverview = {
      generatedAt: now,
      totals: {
        eventsTotal: 0,
        events24h: 0,
        events7d: 0,
        activeReaders7d: 0,
        totalReadSec7d: 0,
        avgReadSecPerArticle7d: 0,
        outboundClicks7d: 0,
        opens7d: 0,
      },
      topArticles7d: [],
      topFeeds30d: [],
    };
    return c.json(empty);
  }

  const [totalsRow, topArtRes, topFeedRes] = await Promise.all([
    c.env.ANALYTICS_DB.prepare(
      `SELECT
         COUNT(*) AS events_total,
         SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS events_24h,
         SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS events_7d,
         COUNT(DISTINCT CASE WHEN created_at >= ? THEN reader_key ELSE NULL END) AS active_readers_7d,
         SUM(CASE WHEN created_at >= ? AND event_type = 'article_read_time' THEN duration_ms ELSE 0 END) AS total_read_ms_7d,
         SUM(CASE WHEN created_at >= ? AND event_type = 'outbound_click' THEN 1 ELSE 0 END) AS outbound_clicks_7d,
         SUM(CASE WHEN created_at >= ? AND event_type = 'article_open' THEN 1 ELSE 0 END) AS opens_7d
       FROM telemetry_events`
    )
      .bind(cutoff24h, cutoff7d, cutoff7d, cutoff7d, cutoff7d, cutoff7d)
      .first<{
        events_total: number;
        events_24h: number;
        events_7d: number;
        active_readers_7d: number;
        total_read_ms_7d: number;
        outbound_clicks_7d: number;
        opens_7d: number;
      }>(),
    c.env.ANALYTICS_DB.prepare(
      `SELECT
         article_id,
         feed_id,
         SUM(opens) AS opens,
         SUM(outbound_clicks) AS outbound_clicks,
         SUM(stars) AS stars,
         SUM(read_laters) AS read_laters,
         SUM(extractions) AS extractions,
         SUM(total_read_ms) AS total_read_ms
       FROM article_engagement_daily
       WHERE day >= ? AND last_event_at >= ?
       GROUP BY article_id, feed_id
       ORDER BY (SUM(opens) + SUM(outbound_clicks) * 2 + SUM(total_read_ms) / 30000) DESC
       LIMIT 15`
    )
      .bind(day7, cutoff7d)
      .all<{
        article_id: string;
        feed_id: string;
        opens: number;
        outbound_clicks: number;
        stars: number;
        read_laters: number;
        extractions: number;
        total_read_ms: number;
      }>(),
    c.env.ANALYTICS_DB.prepare(
      `SELECT
         feed_id,
         SUM(opens) AS opens,
         SUM(outbound_clicks) AS outbound_clicks,
         SUM(total_read_ms) AS total_read_ms
       FROM feed_engagement_daily
       WHERE day >= ? AND last_event_at >= ?
       GROUP BY feed_id
       ORDER BY (SUM(opens) + SUM(outbound_clicks) * 2 + SUM(total_read_ms) / 30000) DESC
       LIMIT 15`
    )
      .bind(day30, cutoff30d)
      .all<{
        feed_id: string;
        opens: number;
        outbound_clicks: number;
        total_read_ms: number;
      }>(),
  ]);

  const artRows = topArtRes.results ?? [];
  const feedRows = topFeedRes.results ?? [];

  // Fetch distinct readers for top articles & feeds from ANALYTICS_DB
  const artReadersMap = new Map<string, number>();
  if (artRows.length > 0) {
    const ids = artRows.map((r) => r.article_id);
    const ph = ids.map(() => '?').join(',');
    const res = await c.env.ANALYTICS_DB.prepare(
      `SELECT article_id, COUNT(DISTINCT reader_key) AS cnt
       FROM article_reader_engagement
       WHERE article_id IN (${ph}) AND last_seen_at >= ?
       GROUP BY article_id`
    )
      .bind(...ids, cutoff7d)
      .all<{ article_id: string; cnt: number }>();
    for (const r of res.results ?? []) artReadersMap.set(r.article_id, r.cnt);
  }

  const feedReadersMap = new Map<string, number>();
  if (feedRows.length > 0) {
    const ids = feedRows.map((r) => r.feed_id);
    const ph = ids.map(() => '?').join(',');
    const res = await c.env.ANALYTICS_DB.prepare(
      `SELECT feed_id, COUNT(DISTINCT reader_key) AS cnt
       FROM article_reader_engagement
       WHERE feed_id IN (${ph}) AND last_seen_at >= ?
       GROUP BY feed_id`
    )
      .bind(...ids, cutoff30d)
      .all<{ feed_id: string; cnt: number }>();
    for (const r of res.results ?? []) feedReadersMap.set(r.feed_id, r.cnt);
  }

  // Enrich article metadata from main DB
  const artMetaMap = new Map<
    string,
    { title: string; url: string; feed_title: string; published_at: number }
  >();
  if (artRows.length > 0) {
    const ids = artRows.map((r) => r.article_id);
    const ph = ids.map(() => '?').join(',');
    const res = await c.env.DB.prepare(
      `SELECT a.id, a.title, a.url, a.published_at, f.title AS feed_title
       FROM articles a JOIN feeds f ON f.id = a.feed_id
       WHERE a.id IN (${ph}) AND COALESCE(f.kind, 'rss') = 'rss'`
    )
      .bind(...ids)
      .all<{ id: string; title: string; url: string; published_at: number; feed_title: string }>();
    for (const r of res.results ?? []) {
      artMetaMap.set(r.id, r);
    }
  }

  // Enrich feed metadata from main DB
  const feedMetaMap = new Map<
    string,
    { title: string; feed_url: string; subscriber_count: number }
  >();
  if (feedRows.length > 0) {
    const ids = feedRows.map((r) => r.feed_id);
    const ph = ids.map(() => '?').join(',');
    const res = await c.env.DB.prepare(
      `SELECT f.id, f.title, f.url AS feed_url, COUNT(s.id) AS subscriber_count
       FROM feeds f LEFT JOIN subscriptions s ON s.feed_id = f.id
       WHERE f.id IN (${ph}) AND COALESCE(f.kind, 'rss') = 'rss'
       GROUP BY f.id`
    )
      .bind(...ids)
      .all<{ id: string; title: string; feed_url: string; subscriber_count: number }>();
    for (const r of res.results ?? []) {
      feedMetaMap.set(r.id, r);
    }
  }

  const totalReadSec7d = Math.round(Number(totalsRow?.total_read_ms_7d || 0) / 1000);
  const opens7d = Number(totalsRow?.opens_7d || 0);

  const overview: AdminTelemetryOverview = {
    generatedAt: now,
    totals: {
      eventsTotal: Number(totalsRow?.events_total || 0),
      events24h: Number(totalsRow?.events_24h || 0),
      events7d: Number(totalsRow?.events_7d || 0),
      activeReaders7d: Number(totalsRow?.active_readers_7d || 0),
      totalReadSec7d,
      avgReadSecPerArticle7d: opens7d > 0 ? Math.round(totalReadSec7d / opens7d) : 0,
      outboundClicks7d: Number(totalsRow?.outbound_clicks_7d || 0),
      opens7d,
    },
    topArticles7d: artRows
      .map((r) => {
        const meta = artMetaMap.get(r.article_id);
        if (!meta) return null;
        const uniqueReaders = Math.max(1, artReadersMap.get(r.article_id) ?? 0);
        const totalReadSec = Math.round((r.total_read_ms || 0) / 1000);
        const avgReadSec = Math.round(totalReadSec / uniqueReaders);
        const score = computeArticlePopularityScore({
          uniqueReaders,
          opens: r.opens,
          outboundClicks: r.outbound_clicks,
          stars: r.stars,
          readLaters: r.read_laters,
          extractions: r.extractions,
          totalReadMs: r.total_read_ms,
          publishedAt: meta.published_at,
          now,
        });
        return {
          articleId: r.article_id,
          title: meta.title,
          feedTitle: meta.feed_title,
          url: meta.url,
          uniqueReaders,
          opens: r.opens,
          outboundClicks: r.outbound_clicks,
          avgReadSec,
          totalReadSec,
          score,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => b.score - a.score),
    topFeeds30d: feedRows
      .map((r) => {
        const meta = feedMetaMap.get(r.feed_id);
        if (!meta) return null;
        const uniqueReaders = Math.max(1, feedReadersMap.get(r.feed_id) ?? 0);
        const totalReadSec = Math.round((r.total_read_ms || 0) / 1000);
        return {
          feedId: r.feed_id,
          title: meta.title,
          feedUrl: meta.feed_url,
          subscriberCount: Number(meta.subscriber_count || 0),
          uniqueReaders,
          opens: r.opens,
          outboundClicks: r.outbound_clicks,
          avgReadSec: r.opens > 0 ? Math.round(totalReadSec / r.opens) : 0,
          totalReadSec,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null),
  };

  return c.json(overview);
});

adminRoutes.get('/costs', async (c) => {
  const now = Date.now();
  const cutoff30d = now - 30 * 86_400_000;
  const cutoffRawWindow = now - TELEMETRY_RAW_RETENTION_DAYS * 86_400_000;
  const day30 = getUtcDayString(cutoff30d);

  const [usersRes, mainStatsRow, subRowStats, analyticsStatsRow, opsStatsRow] = await Promise.all([
    c.env.DB.prepare('SELECT plan, plan_status, plan_expires_at, discount_percent FROM users').all<{
      plan: string | null;
      plan_status: string | null;
      plan_expires_at: number | null;
      discount_percent: number | null;
    }>(),
    c.env.DB.prepare(
      `SELECT
         (SELECT COUNT(*) FROM feeds) AS total_feeds,
         COUNT(*) AS total_articles,
         SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS articles_30d,
         COALESCE(SUM(
           LENGTH(COALESCE(title, '')) +
           LENGTH(COALESCE(summary, ''))
         ), 0) AS article_meta_bytes,
         COALESCE(SUM(COALESCE(content_bytes, 0)), 0) AS r2_content_bytes
       FROM articles`
    )
      .bind(cutoff30d)
      .first<{
        total_feeds: number;
        total_articles: number;
        articles_30d: number;
        article_meta_bytes: number;
        r2_content_bytes: number;
      }>(),
    c.env.DB.prepare(
      `SELECT
         (SELECT COUNT(DISTINCT user_id) FROM sessions WHERE expires_at > ?) AS active_users_30d,
         (SELECT COUNT(*) FROM user_articles WHERE COALESCE(read_at, starred_at, read_later_at, 0) >= ?) AS ua_updated_30d,
         (SELECT COUNT(*) FROM subscriptions) AS total_subs,
         (SELECT COUNT(*) FROM user_articles) AS total_ua`
    )
      .bind(cutoff30d, cutoff30d)
      .first<{
        active_users_30d: number;
        ua_updated_30d: number;
        total_subs: number;
        total_ua: number;
      }>(),
    c.env.ANALYTICS_DB
      ? c.env.ANALYTICS_DB.prepare(
          `SELECT
             (SELECT COUNT(*) FROM telemetry_events) AS events_total,
             (SELECT COUNT(*) FROM telemetry_events WHERE created_at >= ?) AS events_raw_window,
             (SELECT COALESCE(SUM(opens + outbound_clicks + stars + read_laters + subscribes + read_sessions), 0)
              FROM feed_engagement_daily WHERE day >= ?) +
             (SELECT COALESCE(SUM(extractions), 0)
              FROM article_engagement_daily WHERE day >= ?) AS rollup_events_30d,
             (SELECT COUNT(*) FROM article_engagement_daily) AS aed_rows,
             (SELECT COUNT(*) FROM article_reader_engagement) AS aue_rows,
             (SELECT COUNT(*) FROM feed_engagement_daily) AS fed_rows`
        )
          .bind(cutoffRawWindow, day30, day30)
          .first<{
            events_total: number;
            events_raw_window: number;
            rollup_events_30d: number;
            aed_rows: number;
            aue_rows: number;
            fed_rows: number;
          }>()
      : Promise.resolve(null),
    c.env.OPS_DB
      ? c.env.OPS_DB.prepare(
          `SELECT
             (SELECT COUNT(*) FROM admin_audit_logs) AS audit_logs,
             (SELECT COUNT(*) FROM admin_audit_notes) AS audit_notes,
             (SELECT COUNT(*) FROM app_config) AS config_rows`
        ).first<{
          audit_logs: number;
          audit_notes: number;
          config_rows: number;
        }>()
      : Promise.resolve(null),
  ]);

  let freeUsers = 0;
  let plusUsers = 0;
  let proUsers = 0;
  let discountedPaidUsers = 0;
  let compedPaidUsers = 0;
  let annualDiscountUsd = 0;
  for (const u of usersRes.results ?? []) {
    const tier = resolveEffectivePlan(u.plan, u.plan_status, u.plan_expires_at, now);
    const pct = normalizeDiscountPercent(u.discount_percent);
    if (tier === 'pro') {
      proUsers++;
      if (pct > 0) {
        discountedPaidUsers++;
        annualDiscountUsd += PLAN_ANNUAL_PRICES_USD.pro * (pct / 100);
      }
      if (pct === 100) compedPaidUsers++;
    } else if (tier === 'plus') {
      plusUsers++;
      if (pct > 0) {
        discountedPaidUsers++;
        annualDiscountUsd += PLAN_ANNUAL_PRICES_USD.plus * (pct / 100);
      }
      if (pct === 100) compedPaidUsers++;
    } else {
      freeUsers++;
    }
  }
  const totalUsers = freeUsers + plusUsers + proUsers;

  const totalFeeds = Number(mainStatsRow?.total_feeds || 0);
  const totalArticles = Number(mainStatsRow?.total_articles || 0);
  const articlesLast30d = Number(mainStatsRow?.articles_30d || 0);
  const articleMetaBytes = Number(mainStatsRow?.article_meta_bytes || 0);
  const r2ContentEstimatedBytes = Number(mainStatsRow?.r2_content_bytes || 0);
  const totalSubs = Number(subRowStats?.total_subs || 0);
  const totalUa = Number(subRowStats?.total_ua || 0);
  const activeUsers30d = Math.max(Number(subRowStats?.active_users_30d || 0), Math.min(totalUsers, 1));
  const userArticlesUpdated30d = Number(subRowStats?.ua_updated_30d || 0);

  // Core D1 stores article metadata + FTS5 (title/summary/author); HTML bodies live compressed in R2
  const mainDbEstimatedBytes = Math.round(
    articleMetaBytes * 1.45 + totalArticles * 280 + totalFeeds * 600 + totalSubs * 220 + totalUa * 140
  );
  const opsDbEstimatedBytes = Math.round(
    Number(opsStatsRow?.audit_logs || 0) * 520 +
      Number(opsStatsRow?.audit_notes || 0) * 240 +
      Number(opsStatsRow?.config_rows || 0) * 180
  );
  const avgArticleDiskBytes =
    totalArticles > 0 ? Math.round(mainDbEstimatedBytes / totalArticles) : 650;
  const avgArticleR2Bytes =
    totalArticles > 0 ? Math.round(r2ContentEstimatedBytes / totalArticles) : 2_000;

  const telemetryEventsTotal = Number(analyticsStatsRow?.events_total || 0);
  // Raw telemetry_events are pruned after TELEMETRY_RAW_RETENTION_DAYS (7d), so use
  // retained 30d daily rollups or the scaled recent raw-event run rate, whichever is higher.
  const telemetryEventsRawProjected30d = Math.round(
    Number(analyticsStatsRow?.events_raw_window || 0) * (30 / TELEMETRY_RAW_RETENTION_DAYS)
  );
  const telemetryEvents30d = Math.max(
    Number(analyticsStatsRow?.rollup_events_30d || 0),
    telemetryEventsRawProjected30d
  );
  const analyticsDbEstimatedBytes = Math.round(
    telemetryEventsTotal * 260 +
      Number(analyticsStatsRow?.aed_rows || 0) * 180 +
      Number(analyticsStatsRow?.aue_rows || 0) * 180 +
      Number(analyticsStatsRow?.fed_rows || 0) * 160
  );

  // Estimate monthly Worker requests, KV cache ops, & D1 row reads/writes from observed 30d activity + cron schedule
  const cronInvocations30d = 288 * 30; // */5 * * * *
  const estFeedFetches30d = Math.min(totalFeeds * 48 * 30, cronInvocations30d * 25);
  const estUserApiReqs30d = Math.max(activeUsers30d * 600, telemetryEvents30d * 3 + userArticlesUpdated30d * 2);
  const estWorkerRequests30d = cronInvocations30d + estUserApiReqs30d;

  // Each article insert + FTS5 triggers ≈ 6 row writes; each telemetry event + 3 rollups ≈ 4 row writes
  const estD1Writes30d =
    articlesLast30d * 6 + userArticlesUpdated30d + telemetryEvents30d * 4 + estFeedFetches30d;
  const estD1Reads30d = estWorkerRequests30d * 500 + estFeedFetches30d * 20;

  // KV edge cache: favicons (~4.5 KB each), app_config, popular articles (10m TTL), and public profiles
  const kvEstimatedBytes = totalFeeds * 4_500 + totalUsers * 512;
  const estKvReads30d = activeUsers30d * 250 + 3_000;
  const estKvWrites30d = Math.round(totalFeeds * 1.2 + 4_500 + activeUsers30d * 2);

  const report = buildAdminCostsReport(
    {
      totalUsers,
      freeUsers,
      plusUsers,
      proUsers,
      discountedPaidUsers,
      compedPaidUsers,
      annualDiscountUsd,
      activeUsers30d,
      totalFeeds,
      totalArticles,
      articlesLast30d,
      mainDbEstimatedBytes,
      avgArticleDiskBytes,
      avgArticleR2Bytes,
      userArticlesUpdated30d,
      telemetryEventsTotal,
      telemetryEvents30d,
      analyticsDbEstimatedBytes,
      opsDbEstimatedBytes,
      r2ContentEstimatedBytes,
      estR2ClassAOps30d: articlesLast30d,
      estR2ClassBOps30d: Math.max(telemetryEvents30d * 2, activeUsers30d * 180),
      kvEstimatedBytes,
      estKvReads30d,
      estKvWrites30d,
      estWorkerRequests30d,
      estD1Reads30d,
      estD1Writes30d,
    },
    now
  );

  return c.json(report);
});

// ---------------------------------------------------------------------------
// Support Email Intake & Two-Way Replies (stored in dedicated OPS_DB)
// ---------------------------------------------------------------------------

function normalizeTicketStatus(raw: string | null | undefined): SupportTicketStatus {
  if (raw === 'pending' || raw === 'closed') return raw;
  return 'open';
}

function mapSupportTicketRow(r: {
  id: string;
  ticket_number: number;
  sender_email: string;
  sender_name: string | null;
  recipient_email: string;
  subject: string;
  status: string;
  source: string;
  matched_user_id: string | null;
  unread_count: number;
  message_count: number;
  last_message_preview: string | null;
  last_message_at: number;
  created_at: number;
  updated_at: number;
}): SupportTicketSummary {
  return {
    id: r.id,
    ticketNumber: Number(r.ticket_number),
    senderEmail: r.sender_email,
    senderName: r.sender_name ?? null,
    recipientEmail: r.recipient_email,
    subject: r.subject,
    status: normalizeTicketStatus(r.status),
    source: r.source === 'web' ? 'web' : 'email',
    matchedUserId: r.matched_user_id ?? null,
    unreadCount: Number(r.unread_count || 0),
    messageCount: Number(r.message_count || 0),
    lastMessagePreview: r.last_message_preview ?? null,
    lastMessageAt: Number(r.last_message_at),
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
  };
}

function mapSupportMessageRow(r: {
  id: string;
  ticket_id: string;
  direction: string;
  sender_email: string;
  sender_name: string | null;
  recipient_email: string | null;
  subject: string | null;
  body_text: string;
  email_message_id: string | null;
  in_reply_to: string | null;
  attachments_json: string | null;
  delivery_status: string | null;
  created_at: number;
}): SupportMessageItem {
  let attachments: SupportAttachment[] = [];
  if (r.attachments_json) {
    try {
      const parsed = JSON.parse(r.attachments_json);
      if (Array.isArray(parsed)) attachments = parsed as SupportAttachment[];
    } catch {
      attachments = [];
    }
  }
  const direction =
    r.direction === 'outbound' || r.direction === 'note' ? r.direction : 'inbound';
  return {
    id: r.id,
    ticketId: r.ticket_id,
    direction,
    senderEmail: r.sender_email,
    senderName: r.sender_name ?? null,
    recipientEmail: r.recipient_email ?? null,
    subject: r.subject ?? null,
    bodyText: r.body_text,
    emailMessageId: r.email_message_id ?? null,
    inReplyTo: r.in_reply_to ?? null,
    attachments,
    deliveryStatus: r.delivery_status ?? null,
    createdAt: Number(r.created_at),
  };
}

adminRoutes.get('/support', async (c) => {
  const statusParam = (c.req.query('status') || 'all').trim().toLowerCase();
  const q = (c.req.query('q') || '').trim().toLowerCase();

  const where: string[] = [];
  const binds: unknown[] = [];

  if (statusParam === 'open' || statusParam === 'pending' || statusParam === 'closed') {
    where.push('status = ?');
    binds.push(statusParam);
  }
  if (q) {
    const pattern = `%${q}%`;
    const numericQuery = q.replace(/^#/, '');
    if (/^\d+$/.test(numericQuery)) {
      where.push(
        '(ticket_number = ? OR LOWER(sender_email) LIKE ? OR LOWER(COALESCE(sender_name, \'\')) LIKE ? OR LOWER(subject) LIKE ? OR LOWER(COALESCE(last_message_preview, \'\')) LIKE ?)'
      );
      binds.push(Number(numericQuery), pattern, pattern, pattern, pattern);
    } else {
      where.push(
        '(LOWER(sender_email) LIKE ? OR LOWER(COALESCE(sender_name, \'\')) LIKE ? OR LOWER(subject) LIKE ? OR LOWER(COALESCE(last_message_preview, \'\')) LIKE ?)'
      );
      binds.push(pattern, pattern, pattern, pattern);
    }
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const [ticketsRes, countsRow] = await Promise.all([
    c.env.OPS_DB.prepare(
      `SELECT id, ticket_number, sender_email, sender_name, recipient_email, subject, status, source,
              matched_user_id, unread_count, message_count, last_message_preview, last_message_at,
              created_at, updated_at
       FROM support_tickets
       ${whereSql}
       ORDER BY last_message_at DESC
       LIMIT 150`
    )
      .bind(...binds)
      .all<Parameters<typeof mapSupportTicketRow>[0]>(),
    c.env.OPS_DB.prepare(
      `SELECT
         SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END) AS open_count,
         SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_count,
         SUM(CASE WHEN status = 'closed' THEN 1 ELSE 0 END) AS closed_count,
         SUM(CASE WHEN unread_count > 0 THEN 1 ELSE 0 END) AS unread_count
       FROM support_tickets`
    ).first<{
      open_count: number | null;
      pending_count: number | null;
      closed_count: number | null;
      unread_count: number | null;
    }>(),
  ]);

  return c.json({
    tickets: (ticketsRes.results ?? []).map(mapSupportTicketRow),
    counts: {
      open: Number(countsRow?.open_count || 0),
      pending: Number(countsRow?.pending_count || 0),
      closed: Number(countsRow?.closed_count || 0),
      unread: Number(countsRow?.unread_count || 0),
    },
    supportEmail: (c.env.SUPPORT_EMAIL || 'support@wellspring.app').trim(),
  });
});

adminRoutes.get('/support/:id', async (c) => {
  const ticketId = c.req.param('id');
  const ticketRow = await c.env.OPS_DB.prepare(
    `SELECT id, ticket_number, sender_email, sender_name, recipient_email, subject, status, source,
            matched_user_id, unread_count, message_count, last_message_preview, last_message_at,
            created_at, updated_at
     FROM support_tickets
     WHERE id = ?`
  )
    .bind(ticketId)
    .first<Parameters<typeof mapSupportTicketRow>[0]>();

  if (!ticketRow) {
    return c.json({ error: 'Support ticket not found' }, 404);
  }

  // Clear unread badge when an admin opens the ticket
  if (Number(ticketRow.unread_count || 0) > 0) {
    await c.env.OPS_DB.prepare('UPDATE support_tickets SET unread_count = 0 WHERE id = ?')
      .bind(ticketId)
      .run();
    ticketRow.unread_count = 0;
  }

  const [messagesRes, matchedUserRow] = await Promise.all([
    c.env.OPS_DB.prepare(
      `SELECT id, ticket_id, direction, sender_email, sender_name, recipient_email, subject,
              body_text, email_message_id, in_reply_to, attachments_json, delivery_status, created_at
       FROM support_messages
       WHERE ticket_id = ?
       ORDER BY created_at ASC`
    )
      .bind(ticketId)
      .all<Parameters<typeof mapSupportMessageRow>[0]>(),
    c.env.DB.prepare(
      `SELECT u.id, u.email, u.username, u.plan, u.plan_status, u.discount_percent, u.last_login_at, u.created_at,
              (SELECT COUNT(*) FROM subscriptions s WHERE s.user_id = u.id) AS feeds_count
       FROM users u
       WHERE u.id = ? OR LOWER(u.email) = ?
       LIMIT 1`
    )
      .bind(ticketRow.matched_user_id ?? '', ticketRow.sender_email.toLowerCase())
      .first<{
        id: string;
        email: string;
        username: string;
        plan: string;
        plan_status: string;
        discount_percent: number | null;
        last_login_at: number | null;
        created_at: number;
        feeds_count: number;
      }>(),
  ]);

  const matchedUser: SupportMatchedUser | null = matchedUserRow
    ? {
        id: matchedUserRow.id,
        email: matchedUserRow.email,
        username: matchedUserRow.username,
        plan: normalizePlanTier(matchedUserRow.plan),
        planStatus: normalizePlanStatus(matchedUserRow.plan_status),
        discountPercent: normalizeDiscountPercent(matchedUserRow.discount_percent),
        feedsCount: Number(matchedUserRow.feeds_count || 0),
        lastLoginAt:
          matchedUserRow.last_login_at !== null && matchedUserRow.last_login_at !== undefined
            ? Number(matchedUserRow.last_login_at)
            : null,
        createdAt: Number(matchedUserRow.created_at),
      }
    : null;

  return c.json({
    ticket: mapSupportTicketRow(ticketRow),
    messages: (messagesRes.results ?? []).map(mapSupportMessageRow),
    matchedUser,
  });
});

adminRoutes.post('/support/:id/reply', async (c) => {
  const actor = c.get('user');
  const ticketId = c.req.param('id');
  const body = await c.req
    .json<{ bodyText?: string; statusAfter?: SupportTicketStatus }>()
    .catch(() => ({} as { bodyText?: string; statusAfter?: SupportTicketStatus }));

  const replyText = (body.bodyText || '').trim();
  if (!replyText) {
    return c.json({ error: 'Reply message cannot be empty.' }, 400);
  }
  if (replyText.length > 20_000) {
    return c.json({ error: 'Reply message is too long.' }, 400);
  }

  const ticketRow = await c.env.OPS_DB.prepare(
    `SELECT id, ticket_number, sender_email, recipient_email, subject, status
     FROM support_tickets WHERE id = ?`
  )
    .bind(ticketId)
    .first<{
      id: string;
      ticket_number: number;
      sender_email: string;
      recipient_email: string;
      subject: string;
      status: string;
    }>();

  if (!ticketRow) {
    return c.json({ error: 'Support ticket not found' }, 404);
  }

  // Gather prior RFC 2822 Message-IDs in this thread for proper email client threading
  const priorMsgs = await c.env.OPS_DB.prepare(
    `SELECT email_message_id, references_header
     FROM support_messages
     WHERE ticket_id = ? AND direction IN ('inbound', 'outbound') AND email_message_id IS NOT NULL
     ORDER BY created_at ASC`
  )
    .bind(ticketId)
    .all<{ email_message_id: string | null; references_header: string | null }>();

  const refList: string[] = [];
  let latestMsgId: string | null = null;
  for (const m of priorMsgs.results ?? []) {
    for (const id of parseMessageIdList(m.references_header, m.email_message_id)) {
      if (!refList.includes(id)) refList.push(id);
    }
    if (m.email_message_id) latestMsgId = m.email_message_id;
  }

  const replySubject = buildReplySubject(ticketRow.subject, Number(ticketRow.ticket_number));
  const supportEmail = (
    c.env.SUPPORT_EMAIL ||
    ticketRow.recipient_email ||
    'support@wellspring.app'
  ).trim();

  const sendResult = await sendSupportReplyEmail(c.env, {
    to: ticketRow.sender_email,
    fromEmail: supportEmail,
    subject: replySubject,
    bodyText: replyText,
    ticketNumber: Number(ticketRow.ticket_number),
    inReplyTo: latestMsgId,
    references: refList.length > 0 ? refList.slice(-10).join(' ') : latestMsgId,
  });

  const now = Date.now();
  const msgId = generateId();
  const domain = supportEmail.split('@')[1] || 'wellspring.app';
  const storedMessageId = sendResult.messageId
    ? sendResult.messageId.startsWith('<')
      ? sendResult.messageId
      : `<${sendResult.messageId}>`
    : `<wellspring-${msgId}@${domain}>`;

  const nextStatus: SupportTicketStatus =
    body.statusAfter === 'open' || body.statusAfter === 'pending' || body.statusAfter === 'closed'
      ? body.statusAfter
      : 'pending';
  const deliveryStatus = sendResult.sent
    ? 'sent'
    : sendResult.devLogged
    ? 'dev_logged'
    : 'send_failed';

  const preview =
    replyText.replace(/\s+/g, ' ').length > 180
      ? `${replyText.replace(/\s+/g, ' ').slice(0, 177)}…`
      : replyText.replace(/\s+/g, ' ');

  await c.env.OPS_DB.batch([
    c.env.OPS_DB.prepare(
      `INSERT INTO support_messages
         (id, ticket_id, direction, sender_email, sender_name, recipient_email, subject,
          body_text, body_html, email_message_id, in_reply_to, references_header,
          attachments_json, delivery_status, created_at)
       VALUES (?, ?, 'outbound', ?, ?, ?, ?, ?, NULL, ?, ?, ?, '[]', ?, ?)`
    ).bind(
      msgId,
      ticketId,
      supportEmail,
      actor.username || 'Wellspring Support',
      ticketRow.sender_email,
      replySubject,
      replyText,
      storedMessageId,
      latestMsgId,
      refList.length > 0 ? refList.slice(-10).join(' ') : latestMsgId,
      deliveryStatus,
      now
    ),
    c.env.OPS_DB.prepare(
      `UPDATE support_tickets
       SET status = ?,
           unread_count = 0,
           message_count = message_count + 1,
           last_message_preview = ?,
           last_message_at = ?,
           updated_at = ?
       WHERE id = ?`
    ).bind(nextStatus, preview, now, now, ticketId),
  ]);

  await recordAdminAudit(c.env.OPS_DB, {
    actor,
    action: 'support.replied',
    targetType: 'support',
    targetId: ticketId,
    targetLabel: `#${ticketRow.ticket_number} · ${ticketRow.sender_email}`,
    summary: `Replied to ticket #${ticketRow.ticket_number} (${ticketRow.sender_email})`,
    details: {
      status: { from: ticketRow.status, to: nextStatus },
      delivery: deliveryStatus,
    },
  });

  const message: SupportMessageItem = {
    id: msgId,
    ticketId,
    direction: 'outbound',
    senderEmail: supportEmail,
    senderName: actor.username || 'Wellspring Support',
    recipientEmail: ticketRow.sender_email,
    subject: replySubject,
    bodyText: replyText,
    emailMessageId: storedMessageId,
    inReplyTo: latestMsgId,
    attachments: [],
    deliveryStatus,
    createdAt: now,
  };

  return c.json(
    {
      message,
      delivered: sendResult.sent,
      devLogged: sendResult.devLogged,
      status: nextStatus,
    },
    201
  );
});

adminRoutes.post('/support/:id/notes', async (c) => {
  const actor = c.get('user');
  const ticketId = c.req.param('id');
  const body = await c.req
    .json<{ bodyText?: string }>()
    .catch(() => ({} as { bodyText?: string }));

  const noteText = (body.bodyText || '').trim();
  if (!noteText) {
    return c.json({ error: 'Internal note cannot be empty.' }, 400);
  }
  if (noteText.length > 10_000) {
    return c.json({ error: 'Internal note is too long.' }, 400);
  }

  const ticketRow = await c.env.OPS_DB.prepare(
    'SELECT id, ticket_number, sender_email FROM support_tickets WHERE id = ?'
  )
    .bind(ticketId)
    .first<{ id: string; ticket_number: number; sender_email: string }>();

  if (!ticketRow) {
    return c.json({ error: 'Support ticket not found' }, 404);
  }

  const now = Date.now();
  const msgId = generateId();

  await c.env.OPS_DB.batch([
    c.env.OPS_DB.prepare(
      `INSERT INTO support_messages
         (id, ticket_id, direction, sender_email, sender_name, recipient_email, subject,
          body_text, body_html, email_message_id, in_reply_to, references_header,
          attachments_json, delivery_status, created_at)
       VALUES (?, ?, 'note', ?, ?, NULL, NULL, ?, NULL, NULL, NULL, NULL, '[]', 'internal', ?)`
    ).bind(msgId, ticketId, actor.email, actor.username, noteText, now),
    c.env.OPS_DB.prepare('UPDATE support_tickets SET updated_at = ? WHERE id = ?').bind(now, ticketId),
  ]);

  await recordAdminAudit(c.env.OPS_DB, {
    actor,
    action: 'support.note_added',
    targetType: 'support',
    targetId: ticketId,
    targetLabel: `#${ticketRow.ticket_number} · ${ticketRow.sender_email}`,
    summary: `Added internal note to ticket #${ticketRow.ticket_number}`,
  });

  const message: SupportMessageItem = {
    id: msgId,
    ticketId,
    direction: 'note',
    senderEmail: actor.email,
    senderName: actor.username,
    recipientEmail: null,
    subject: null,
    bodyText: noteText,
    emailMessageId: null,
    inReplyTo: null,
    attachments: [],
    deliveryStatus: 'internal',
    createdAt: now,
  };

  return c.json({ message }, 201);
});

adminRoutes.patch('/support/:id', async (c) => {
  const actor = c.get('user');
  const ticketId = c.req.param('id');
  const body = await c.req
    .json<{ status?: SupportTicketStatus }>()
    .catch(() => ({} as { status?: SupportTicketStatus }));

  if (body.status !== 'open' && body.status !== 'pending' && body.status !== 'closed') {
    return c.json({ error: 'Status must be open, pending, or closed.' }, 400);
  }

  const existing = await c.env.OPS_DB.prepare(
    'SELECT id, ticket_number, sender_email, status FROM support_tickets WHERE id = ?'
  )
    .bind(ticketId)
    .first<{ id: string; ticket_number: number; sender_email: string; status: string }>();

  if (!existing) {
    return c.json({ error: 'Support ticket not found' }, 404);
  }

  const now = Date.now();
  await c.env.OPS_DB.prepare('UPDATE support_tickets SET status = ?, updated_at = ? WHERE id = ?')
    .bind(body.status, now, ticketId)
    .run();

  if (existing.status !== body.status) {
    await recordAdminAudit(c.env.OPS_DB, {
      actor,
      action: 'support.status_updated',
      targetType: 'support',
      targetId: ticketId,
      targetLabel: `#${existing.ticket_number} · ${existing.sender_email}`,
      summary: `Changed ticket #${existing.ticket_number} status ${existing.status} → ${body.status}`,
      details: { status: { from: existing.status, to: body.status } },
    });
  }

  return c.json({ ok: true, status: body.status });
});

adminRoutes.post('/support/simulate', async (c) => {
  const body = await c.req
    .json<{
      fromEmail?: string;
      fromName?: string;
      subject?: string;
      bodyText?: string;
      inReplyTo?: string;
    }>()
    .catch(
      () =>
        ({} as {
          fromEmail?: string;
          fromName?: string;
          subject?: string;
          bodyText?: string;
          inReplyTo?: string;
        })
    );

  const fromEmail = (body.fromEmail || '').trim().toLowerCase();
  const subject = (body.subject || '').trim();
  const bodyText = (body.bodyText || '').trim();
  if (!fromEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fromEmail)) {
    return c.json({ error: 'Valid sender email is required.' }, 400);
  }
  if (!subject || !bodyText) {
    return c.json({ error: 'Subject and message body are required.' }, 400);
  }

  const toEmail = (c.env.SUPPORT_EMAIL || 'support@wellspring.app').trim();
  const msgIdHeader = `<sim-${generateId()}@example.com>`;
  const fromHeader = body.fromName?.trim()
    ? `${body.fromName.trim()} <${fromEmail}>`
    : fromEmail;

  const mimeLines = [
    `From: ${fromHeader}`,
    `To: ${toEmail}`,
    `Subject: ${subject}`,
    `Message-ID: ${msgIdHeader}`,
    ...(body.inReplyTo?.trim()
      ? [`In-Reply-To: ${body.inReplyTo.trim()}`, `References: ${body.inReplyTo.trim()}`]
      : []),
    'Content-Type: text/plain; charset=utf-8',
    '',
    bodyText,
  ];
  const rawBytes = new TextEncoder().encode(mimeLines.join('\r\n'));
  const rawStream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(rawBytes);
      controller.close();
    },
  });

  const headers = new Headers({
    subject,
    'message-id': msgIdHeader,
    ...(body.inReplyTo?.trim()
      ? { 'in-reply-to': body.inReplyTo.trim(), references: body.inReplyTo.trim() }
      : {}),
  });

  const result = await ingestInboundEmail(c.env, {
    from: fromEmail,
    to: toEmail,
    headers,
    raw: rawStream,
    rawSize: rawBytes.byteLength,
  });

  return c.json(result, 201);
});
