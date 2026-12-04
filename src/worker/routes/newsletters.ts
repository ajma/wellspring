import { Hono } from 'hono';
import type { AppContext } from '../env';
import { generateId, requireAuth } from '../auth';
import { enforceRateLimit } from '../security';
import {
  buildNewsletterAddress,
  buildSampleNewsletterRawMime,
  generateNewsletterLocalPart,
  getNewsletterEmailDomain,
  ingestNewsletterEmail,
} from '../newsletters';
import {
  checkFeedLimit,
  checkNewsletterPermission,
  planLimitResponse,
} from '../plan-guard';
import { ensureFolder, getSidebarSnapshot, PlanLimitError } from './feeds';
import { EFFECTIVE_IS_READ_SQL } from './articles';
import {
  MAX_NEWSLETTER_EMAILS_PER_FEED_DAY,
  getArchiveCutoffMs,
  getPlanLimits,
  getUtcDateKey,
  type NewsletterInbox,
  type PlanTier,
} from '../../shared/types';

export const newsletterRoutes = new Hono<AppContext>();

newsletterRoutes.use('*', requireAuth);

interface InboxRow {
  id: string;
  feed_id: string;
  subscription_id: string;
  local_part: string;
  label: string;
  folder_id: string | null;
  paused: number;
  emails_received: number;
  daily_count_date?: string | null;
  daily_count?: number | null;
  last_email_at: number | null;
  last_sender_email: string | null;
  created_at: number;
}

async function listUserNewsletterInboxes(
  db: D1Database,
  userId: string,
  plan: PlanTier,
  domain: string,
  now = Date.now()
): Promise<NewsletterInbox[]> {
  const todayKey = getUtcDateKey(now);
  const archiveCutoff = getArchiveCutoffMs(plan, now);
  const unreadWhere = archiveCutoff !== null ? 'AND a.published_at >= ?' : '';
  const unreadBinds: unknown[] = archiveCutoff !== null ? [userId, archiveCutoff] : [userId];

  const [inboxesRes, unreadRes] = await Promise.all([
    db
      .prepare(
        `SELECT ni.id, ni.feed_id, s.id AS subscription_id, ni.local_part, ni.label,
                s.folder_id, ni.paused, ni.emails_received, ni.daily_count_date, ni.daily_count,
                ni.last_email_at, ni.last_sender_email, ni.created_at
         FROM newsletter_inboxes ni
         JOIN subscriptions s ON s.feed_id = ni.feed_id AND s.user_id = ni.user_id
         WHERE ni.user_id = ?
         ORDER BY ni.created_at DESC`
      )
      .bind(userId)
      .all<InboxRow>(),
    db
      .prepare(
        `SELECT a.feed_id, COUNT(*) AS unread_count
         FROM newsletter_inboxes ni
         JOIN subscriptions s ON s.feed_id = ni.feed_id AND s.user_id = ni.user_id
         JOIN articles a ON a.feed_id = ni.feed_id
         LEFT JOIN user_articles ua ON ua.article_id = a.id AND ua.user_id = ni.user_id
         WHERE ni.user_id = ?
           AND ${EFFECTIVE_IS_READ_SQL} = 0
           AND COALESCE(ua.is_muted, 0) = 0
           ${unreadWhere}
         GROUP BY a.feed_id`
      )
      .bind(...unreadBinds)
      .all<{ feed_id: string; unread_count: number }>(),
  ]);

  const unreadByFeed = new Map<string, number>(
    (unreadRes.results ?? []).map((r) => [r.feed_id, Number(r.unread_count || 0)])
  );

  return (inboxesRes.results ?? []).map((r) => ({
    id: r.id,
    feedId: r.feed_id,
    subscriptionId: r.subscription_id,
    label: r.label,
    address: buildNewsletterAddress(r.local_part, domain),
    localPart: r.local_part,
    folderId: r.folder_id,
    paused: Boolean(r.paused),
    emailsReceived: Number(r.emails_received || 0),
    emailsToday: r.daily_count_date === todayKey ? Number(r.daily_count || 0) : 0,
    dailyLimit: MAX_NEWSLETTER_EMAILS_PER_FEED_DAY,
    lastEmailAt: r.last_email_at,
    lastSenderEmail: r.last_sender_email,
    unreadCount: unreadByFeed.get(r.feed_id) ?? 0,
    createdAt: r.created_at,
  }));
}

async function allocateUniqueLocalPart(db: D1Database, label: string): Promise<string> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const candidate = generateNewsletterLocalPart(label);
    const existing = await db
      .prepare('SELECT id FROM newsletter_inboxes WHERE LOWER(local_part) = ? LIMIT 1')
      .bind(candidate)
      .first<{ id: string }>();
    if (!existing) return candidate;
  }
  return `nl-${generateId().replace(/-/g, '').slice(0, 14)}`;
}

// GET /api/newsletters — list user's dedicated newsletter inboxes
newsletterRoutes.get('/', async (c) => {
  const user = c.get('user');
  const domain = getNewsletterEmailDomain(c.env);
  const limits = getPlanLimits(user.plan);
  const inboxes = await listUserNewsletterInboxes(c.env.DB, user.id, user.plan, domain);
  return c.json({
    allowed: limits.allowNewsletters,
    domain,
    inboxes,
    devSimulateEnabled: c.env.ALLOW_DEV_PLAN_SWITCH === 'true',
  });
});

// POST /api/newsletters — create a new dedicated newsletter email address + feed
newsletterRoutes.post('/', async (c) => {
  const user = c.get('user');
  const permViolation = checkNewsletterPermission(user);
  if (permViolation) {
    return planLimitResponse(c, permViolation);
  }

  const rl = await enforceRateLimit({
    scope: 'newsletters:create',
    key: user.id,
    maxRequests: 25,
    windowSec: 15 * 60,
    binding: c.env.RATE_LIMIT_API,
    kv: c.env.CACHE_KV,
  });
  if (!rl.allowed) {
    c.header('Retry-After', String(rl.retryAfterSec));
    return c.json({ error: 'Too many newsletter addresses created in a short time. Please try again shortly.' }, 429);
  }

  const feedViolation = await checkFeedLimit(c.env.DB, user, 1);
  if (feedViolation) {
    return planLimitResponse(c, feedViolation);
  }

  const body = await c.req
    .json<{ label?: string; folderId?: string | null; newFolderName?: string | null }>()
    .catch(() => ({} as { label?: string; folderId?: string | null; newFolderName?: string | null }));

  const label = (body.label || '').trim().slice(0, 80);
  if (!label) {
    return c.json({ error: 'Please provide a name for this newsletter feed.' }, 400);
  }

  let folderId: string | null = body.folderId || null;
  if (folderId) {
    const ownedFolder = await c.env.DB.prepare('SELECT id FROM folders WHERE id = ? AND user_id = ?')
      .bind(folderId, user.id)
      .first<{ id: string }>();
    if (!ownedFolder) folderId = null;
  } else if (body.newFolderName && body.newFolderName.trim()) {
    try {
      folderId = await ensureFolder(c.env.DB, user, body.newFolderName.trim());
    } catch (err) {
      if (err instanceof PlanLimitError) {
        return planLimitResponse(c, err.violation);
      }
      return c.json({ error: err instanceof Error ? err.message : 'Failed to create folder.' }, 400);
    }
  }

  const now = Date.now();
  const domain = getNewsletterEmailDomain(c.env);
  const inboxId = generateId();
  const feedId = generateId();
  const subscriptionId = generateId();
  const localPart = await allocateUniqueLocalPart(c.env.DB, label);
  const address = buildNewsletterAddress(localPart, domain);
  const feedUrl = `newsletter://${inboxId}`;

  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO feeds (id, kind, url, site_url, title, description, icon_url, last_fetched_at, created_at)
       VALUES (?, 'newsletter', ?, NULL, ?, ?, NULL, ?, ?)`
    ).bind(feedId, feedUrl, label, `Newsletter inbox · ${address}`, now, now),
    c.env.DB.prepare(
      `INSERT INTO newsletter_inboxes
         (id, user_id, feed_id, local_part, label, paused, emails_received, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?)`
    ).bind(inboxId, user.id, feedId, localPart, label, now, now),
    c.env.DB.prepare(
      `INSERT INTO subscriptions (id, user_id, feed_id, folder_id, custom_title, created_at)
       VALUES (?, ?, ?, ?, NULL, ?)`
    ).bind(subscriptionId, user.id, feedId, folderId, now),
  ]);

  const inbox: NewsletterInbox = {
    id: inboxId,
    feedId,
    subscriptionId,
    label,
    address,
    localPart,
    folderId,
    paused: false,
    emailsReceived: 0,
    emailsToday: 0,
    dailyLimit: MAX_NEWSLETTER_EMAILS_PER_FEED_DAY,
    lastEmailAt: null,
    lastSenderEmail: null,
    unreadCount: 0,
    createdAt: now,
  };
  const sidebar = await getSidebarSnapshot(c.env.DB, user.id, user.plan, domain);
  return c.json({ inbox, sidebar }, 201);
});

// PATCH /api/newsletters/:id — update label, folder, or paused status
newsletterRoutes.patch('/:id', async (c) => {
  const user = c.get('user');
  const inboxId = c.req.param('id');
  const domain = getNewsletterEmailDomain(c.env);

  const existing = await c.env.DB.prepare(
    `SELECT ni.id, ni.feed_id, ni.local_part, ni.label, ni.paused, ni.emails_received,
            ni.last_email_at, ni.last_sender_email, ni.created_at, s.id AS subscription_id, s.folder_id
     FROM newsletter_inboxes ni
     JOIN subscriptions s ON s.feed_id = ni.feed_id AND s.user_id = ni.user_id
     WHERE ni.id = ? AND ni.user_id = ?`
  )
    .bind(inboxId, user.id)
    .first<InboxRow>();

  if (!existing) {
    return c.json({ error: 'Newsletter inbox not found.' }, 404);
  }

  const body = await c.req
    .json<{ label?: string; folderId?: string | null; paused?: boolean }>()
    .catch(() => ({} as { label?: string; folderId?: string | null; paused?: boolean }));

  const now = Date.now();
  const nextLabel =
    typeof body.label === 'string' && body.label.trim()
      ? body.label.trim().slice(0, 80)
      : existing.label;
  const nextPaused = typeof body.paused === 'boolean' ? (body.paused ? 1 : 0) : existing.paused;

  let nextFolderId = existing.folder_id;
  if ('folderId' in body) {
    if (body.folderId) {
      const owned = await c.env.DB.prepare('SELECT id FROM folders WHERE id = ? AND user_id = ?')
        .bind(body.folderId, user.id)
        .first<{ id: string }>();
      nextFolderId = owned ? owned.id : null;
    } else {
      nextFolderId = null;
    }
  }

  const stmts: D1PreparedStatement[] = [
    c.env.DB.prepare(
      'UPDATE newsletter_inboxes SET label = ?, paused = ?, updated_at = ? WHERE id = ? AND user_id = ?'
    ).bind(nextLabel, nextPaused, now, inboxId, user.id),
  ];

  if (nextLabel !== existing.label) {
    stmts.push(
      c.env.DB.prepare('UPDATE feeds SET title = ? WHERE id = ?').bind(nextLabel, existing.feed_id),
      c.env.DB.prepare('UPDATE subscriptions SET custom_title = NULL WHERE id = ? AND user_id = ?').bind(
        existing.subscription_id,
        user.id
      )
    );
  }
  if ('folderId' in body) {
    stmts.push(
      c.env.DB.prepare('UPDATE subscriptions SET folder_id = ? WHERE id = ? AND user_id = ?').bind(
        nextFolderId,
        existing.subscription_id,
        user.id
      )
    );
  }

  await c.env.DB.batch(stmts);

  const inboxes = await listUserNewsletterInboxes(c.env.DB, user.id, user.plan, domain);
  const updated = inboxes.find((i) => i.id === inboxId) ?? null;
  const sidebar = await getSidebarSnapshot(c.env.DB, user.id, user.plan, domain);
  return c.json({ inbox: updated, sidebar });
});

// POST /api/newsletters/:id/rotate — issue a fresh email address while keeping feed history & rules
newsletterRoutes.post('/:id/rotate', async (c) => {
  const user = c.get('user');
  const permViolation = checkNewsletterPermission(user);
  if (permViolation) {
    return planLimitResponse(c, permViolation);
  }

  const inboxId = c.req.param('id');
  const domain = getNewsletterEmailDomain(c.env);

  const existing = await c.env.DB.prepare(
    'SELECT id, feed_id, label FROM newsletter_inboxes WHERE id = ? AND user_id = ?'
  )
    .bind(inboxId, user.id)
    .first<{ id: string; feed_id: string; label: string }>();

  if (!existing) {
    return c.json({ error: 'Newsletter inbox not found.' }, 404);
  }

  const now = Date.now();
  const newLocalPart = await allocateUniqueLocalPart(c.env.DB, existing.label);
  const newAddress = buildNewsletterAddress(newLocalPart, domain);

  await c.env.DB.batch([
    c.env.DB.prepare(
      'UPDATE newsletter_inboxes SET local_part = ?, updated_at = ? WHERE id = ? AND user_id = ?'
    ).bind(newLocalPart, now, inboxId, user.id),
    c.env.DB.prepare('UPDATE feeds SET description = ? WHERE id = ?').bind(
      `Newsletter inbox · ${newAddress}`,
      existing.feed_id
    ),
  ]);

  const inboxes = await listUserNewsletterInboxes(c.env.DB, user.id, user.plan, domain);
  const updated = inboxes.find((i) => i.id === inboxId) ?? null;
  const sidebar = await getSidebarSnapshot(c.env.DB, user.id, user.plan, domain);
  return c.json({ inbox: updated, sidebar });
});

// POST /api/newsletters/:id/test — deliver a sample newsletter issue through the real MIME ingestion pipeline
newsletterRoutes.post('/:id/test', async (c) => {
  const user = c.get('user');
  const permViolation = checkNewsletterPermission(user);
  if (permViolation) {
    return planLimitResponse(c, permViolation);
  }

  const rl = await enforceRateLimit({
    scope: 'newsletters:test',
    key: user.id,
    maxRequests: 10,
    windowSec: 15 * 60,
    binding: c.env.RATE_LIMIT_API,
    kv: c.env.CACHE_KV,
  });
  if (!rl.allowed) {
    c.header('Retry-After', String(rl.retryAfterSec));
    return c.json({ error: 'Too many sample issues sent in a short time. Please try again shortly.' }, 429);
  }

  const inboxId = c.req.param('id');
  const domain = getNewsletterEmailDomain(c.env);

  const existing = await c.env.DB.prepare(
    'SELECT id, feed_id, local_part, label, paused FROM newsletter_inboxes WHERE id = ? AND user_id = ?'
  )
    .bind(inboxId, user.id)
    .first<{ id: string; feed_id: string; local_part: string; label: string; paused: number }>();

  if (!existing) {
    return c.json({ error: 'Newsletter inbox not found.' }, 404);
  }
  if (Number(existing.paused) === 1) {
    return c.json({ error: 'Resume this newsletter address before sending a sample issue.' }, 400);
  }

  const isDevSimulate = c.env.ALLOW_DEV_PLAN_SWITCH === 'true';
  const body = isDevSimulate
    ? await c.req
        .json<{ fromName?: string; fromEmail?: string; subject?: string; html?: string; text?: string }>()
        .catch(() => ({} as { fromName?: string; fromEmail?: string; subject?: string; html?: string; text?: string }))
    : {};

  const toAddress = buildNewsletterAddress(existing.local_part, domain);
  const rawMime = buildSampleNewsletterRawMime({
    toAddress,
    inboxLabel: existing.label,
    ...(isDevSimulate
      ? {
          fromName: body.fromName,
          fromEmail: body.fromEmail,
          subject: body.subject,
          html: body.html,
          text: body.text,
        }
      : {}),
  });

  const bytes = new TextEncoder().encode(rawMime);
  const rawStream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });

  const result = await ingestNewsletterEmail(c.env, {
    from: (isDevSimulate && body.fromEmail) || 'digest@wellspring.app',
    to: toAddress,
    headers: new Headers({
      subject: (isDevSimulate && body.subject) || `Welcome to ${existing.label}`,
    }),
    raw: rawStream,
    rawSize: bytes.byteLength,
  });

  if (result.status === 'rate_limited') {
    return c.json(
      { error: result.reason || `Daily email limit (${MAX_NEWSLETTER_EMAILS_PER_FEED_DAY}/day) reached for this newsletter feed.` },
      429
    );
  }

  const inboxes = await listUserNewsletterInboxes(c.env.DB, user.id, user.plan, domain);
  const updated = inboxes.find((i) => i.id === inboxId) ?? null;
  const sidebar = await getSidebarSnapshot(c.env.DB, user.id, user.plan, domain);

  return c.json({
    ok: result.status === 'ingested',
    articleId: result.articleId ?? null,
    title: result.title ?? null,
    inbox: updated,
    sidebar,
  });
});

// DELETE /api/newsletters/:id — deactivate address and unsubscribe (retains starred/read-later articles)
newsletterRoutes.delete('/:id', async (c) => {
  const user = c.get('user');
  const inboxId = c.req.param('id');
  const domain = getNewsletterEmailDomain(c.env);

  const existing = await c.env.DB.prepare(
    'SELECT id, feed_id FROM newsletter_inboxes WHERE id = ? AND user_id = ?'
  )
    .bind(inboxId, user.id)
    .first<{ id: string; feed_id: string }>();

  if (!existing) {
    return c.json({ error: 'Newsletter inbox not found.' }, 404);
  }

  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM newsletter_inboxes WHERE id = ? AND user_id = ?').bind(inboxId, user.id),
    c.env.DB.prepare('DELETE FROM subscriptions WHERE feed_id = ? AND user_id = ?').bind(existing.feed_id, user.id),
  ]);

  const sidebar = await getSidebarSnapshot(c.env.DB, user.id, user.plan, domain);
  return c.json({ ok: true, sidebar });
});
