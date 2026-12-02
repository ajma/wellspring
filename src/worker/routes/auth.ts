import { Hono } from 'hono';
import type { AppContext } from '../env';
import {
  createSession,
  destroySession,
  generateId,
  generateToken,
  getSessionUser,
  hashPassword,
  isEmailInAdminAllowlist,
  parsePreferences,
  requireAuth,
  verifyPassword,
} from '../auth';
import {
  DEFAULT_PREFERENCES,
  getPlanLimits,
  normalizePlanStatus,
  normalizePlanTier,
  resolveEffectivePlan,
  type PlanTier,
  type UserPreferences,
} from '../../shared/types';
import { checkFeverApiPermission, getUserPlanUsage, planLimitResponse } from '../plan-guard';
import { computeFeverApiKey } from '../md5';
import { DORMANT_USER_THRESHOLD_MS, wakeUserFeeds } from '../feeds-service';

export const authRoutes = new Hono<AppContext>();

authRoutes.post('/register', async (c) => {
  const body = await c.req.json<{ email?: string; username?: string; password?: string }>().catch(() => ({} as { email?: string; username?: string; password?: string }));
  const email = (body.email || '').trim().toLowerCase();
  const username = (body.username || '').trim();
  const password = body.password || '';

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return c.json({ error: 'Please enter a valid email address.' }, 400);
  }
  if (username.length < 2 || username.length > 40) {
    return c.json({ error: 'Username must be between 2 and 40 characters.' }, 400);
  }
  if (password.length < 8) {
    return c.json({ error: 'Password must be at least 8 characters.' }, 400);
  }

  const existing = await c.env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
  if (existing) {
    return c.json({ error: 'An account with this email already exists.' }, 409);
  }

  const { hash, salt } = await hashPassword(password);
  const id = generateId();
  const now = Date.now();
  const preferencesJson = JSON.stringify(DEFAULT_PREFERENCES);

  const isAdmin = isEmailInAdminAllowlist(email, c.env.ADMIN_EMAILS);

  await c.env.DB.prepare(
    `INSERT INTO users (id, email, username, password_hash, password_salt, is_admin, preferences_json, last_active_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(id, email, username, hash, salt, isAdmin ? 1 : 0, preferencesJson, now, now)
    .run();

  await createSession(c, id);

  return c.json(
    {
      user: {
        id,
        email,
        username,
        isAdmin,
        plan: 'free' as PlanTier,
        planStatus: 'active' as const,
        planExpiresAt: null,
        preferences: DEFAULT_PREFERENCES,
        createdAt: now,
      },
      devPlanSwitchEnabled: c.env.ALLOW_DEV_PLAN_SWITCH === 'true',
    },
    201
  );
});

authRoutes.post('/login', async (c) => {
  const body = await c.req.json<{ email?: string; password?: string }>().catch(() => ({} as { email?: string; password?: string }));
  const email = (body.email || '').trim().toLowerCase();
  const password = body.password || '';

  if (!email || !password) {
    return c.json({ error: 'Email and password are required.' }, 400);
  }

  const row = await c.env.DB.prepare(
    'SELECT id, email, username, password_hash, password_salt, is_admin, plan, plan_status, plan_expires_at, preferences_json, last_active_at, created_at FROM users WHERE email = ?'
  )
    .bind(email)
    .first<{
      id: string;
      email: string;
      username: string;
      password_hash: string;
      password_salt: string;
      is_admin: number;
      plan: string;
      plan_status: string;
      plan_expires_at: number | null;
      preferences_json: string;
      last_active_at: number | null;
      created_at: number;
    }>();

  if (!row) {
    return c.json({ error: 'Invalid email or password.' }, 401);
  }

  const valid = await verifyPassword(password, row.password_hash, row.password_salt);
  if (!valid) {
    return c.json({ error: 'Invalid email or password.' }, 401);
  }

  const now = Date.now();
  const effectivePlan = resolveEffectivePlan(row.plan, row.plan_status, row.plan_expires_at, now);
  await c.env.DB.prepare('UPDATE users SET last_active_at = ? WHERE id = ?').bind(now, row.id).run();
  if (row.last_active_at === null || now - row.last_active_at >= DORMANT_USER_THRESHOLD_MS) {
    await wakeUserFeeds(c.env.DB, row.id, getPlanLimits(effectivePlan).cronPollIntervalMs, now);
  }

  await createSession(c, row.id);

  return c.json({
    user: {
      id: row.id,
      email: row.email,
      username: row.username,
      isAdmin: Boolean(row.is_admin) || isEmailInAdminAllowlist(row.email, c.env.ADMIN_EMAILS),
      plan: effectivePlan,
      planStatus: normalizePlanStatus(row.plan_status),
      planExpiresAt: row.plan_expires_at,
      preferences: parsePreferences(row.preferences_json),
      createdAt: row.created_at,
    },
    devPlanSwitchEnabled: c.env.ALLOW_DEV_PLAN_SWITCH === 'true',
  });
});

authRoutes.post('/logout', async (c) => {
  await destroySession(c);
  return c.json({ ok: true });
});

authRoutes.get('/me', async (c) => {
  const session = await getSessionUser(c);
  if (!session) {
    return c.json({ user: null, devPlanSwitchEnabled: c.env.ALLOW_DEV_PLAN_SWITCH === 'true' });
  }
  return c.json({
    user: session.user,
    devPlanSwitchEnabled: c.env.ALLOW_DEV_PLAN_SWITCH === 'true',
  });
});

authRoutes.get('/usage', requireAuth, async (c) => {
  const user = c.get('user');
  const usage = await getUserPlanUsage(c.env.DB, user.id);
  return c.json({
    plan: user.plan,
    planStatus: user.planStatus,
    planExpiresAt: user.planExpiresAt,
    limits: getPlanLimits(user.plan),
    usage,
  });
});

// Local development helper for testing plan tiers (strictly disabled unless ALLOW_DEV_PLAN_SWITCH=true)
authRoutes.patch('/dev-plan', requireAuth, async (c) => {
  if (c.env.ALLOW_DEV_PLAN_SWITCH !== 'true') {
    return c.json({ error: 'Not found' }, 404);
  }
  const user = c.get('user');
  const body = await c.req.json<{ plan?: string }>().catch(() => ({} as { plan?: string }));
  const nextPlan = normalizePlanTier(body.plan);

  await c.env.DB.prepare('UPDATE users SET plan = ?, plan_status = ?, plan_expires_at = NULL WHERE id = ?')
    .bind(nextPlan, 'active', user.id)
    .run();

  const updatedUser = {
    ...user,
    plan: nextPlan,
    planStatus: 'active' as const,
    planExpiresAt: null,
  };
  const usage = await getUserPlanUsage(c.env.DB, user.id);

  return c.json({
    user: updatedUser,
    limits: getPlanLimits(nextPlan),
    usage,
  });
});

authRoutes.patch('/preferences', requireAuth, async (c) => {
  const user = c.get('user');
  const patch = await c.req.json<Partial<UserPreferences>>().catch(() => ({}));
  const merged: UserPreferences = {
    ...user.preferences,
    ...patch,
  };
  // Validate & clamp preferences safely
  const validViews = new Set(['list', 'expanded', 'column', 'card', 'magazine']);
  const validDensities = new Set(['comfort', 'compact', 'ultra']);
  if (!validViews.has(merged.defaultView)) merged.defaultView = 'list';
  if (!validDensities.has(merged.listDensity)) merged.listDensity = 'comfort';
  merged.sortOrder = merged.sortOrder === 'oldest' ? 'oldest' : 'newest';
  merged.filterMode = merged.filterMode === 'all' ? 'all' : 'unread';
  merged.sidebarFilterMode = merged.sidebarFilterMode === 'unread' ? 'unread' : 'all';
  merged.sidebarSortMode = merged.sidebarSortMode === 'unread' ? 'unread' : 'alpha';
  merged.fontSize = Math.max(13, Math.min(22, Number(merged.fontSize) || 16));
  merged.columnListWidth = Math.max(260, Math.min(760, Math.round(Number(merged.columnListWidth) || 400)));
  merged.markReadOnOpen = Boolean(merged.markReadOnOpen);
  merged.markReadOnScroll = Boolean(merged.markReadOnScroll);

  await c.env.DB.prepare('UPDATE users SET preferences_json = ? WHERE id = ?')
    .bind(JSON.stringify(merged), user.id)
    .run();

  return c.json({ preferences: merged });
});

// Fever API sync credentials (Plus & Pro)
authRoutes.get('/fever', requireAuth, async (c) => {
  const user = c.get('user');
  const row = await c.env.DB.prepare('SELECT fever_api_key FROM users WHERE id = ?')
    .bind(user.id)
    .first<{ fever_api_key: string | null }>();
  const origin = new URL(c.req.url).origin;
  return c.json({
    enabled: Boolean(row?.fever_api_key),
    allowed: getPlanLimits(user.plan).allowFeverApi,
    endpointUrl: `${origin}/api/fever`,
    email: user.email,
  });
});

authRoutes.post('/fever', requireAuth, async (c) => {
  const user = c.get('user');
  const violation = checkFeverApiPermission(user);
  if (violation) {
    return planLimitResponse(c, violation);
  }

  const body = await c.req.json<{ password?: string }>().catch(() => ({} as { password?: string }));
  const rawPassword = (body.password || '').trim() || `ws_${generateToken(12)}`;
  if (rawPassword.length < 8) {
    return c.json({ error: 'API password must be at least 8 characters.' }, 400);
  }

  const apiKey = computeFeverApiKey(user.email, rawPassword);
  await c.env.DB.prepare('UPDATE users SET fever_api_key = ? WHERE id = ?')
    .bind(apiKey, user.id)
    .run();

  const origin = new URL(c.req.url).origin;
  return c.json({
    enabled: true,
    allowed: true,
    endpointUrl: `${origin}/api/fever`,
    email: user.email,
    password: rawPassword,
  });
});

authRoutes.delete('/fever', requireAuth, async (c) => {
  const user = c.get('user');
  await c.env.DB.prepare('UPDATE users SET fever_api_key = NULL WHERE id = ?').bind(user.id).run();
  return c.json({ enabled: false });
});
