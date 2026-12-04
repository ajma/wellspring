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
  sha256Hex,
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
import { CACHE_KEYS, kvDelete } from '../cache';
import { getAppConfig } from '../config';
import { sendPasswordResetEmail } from '../email';
import { enforceRateLimit, getClientIp, verifyTurnstileToken } from '../security';
import { DORMANT_USER_THRESHOLD_MS, wakeUserFeeds } from '../feeds-service';
import { sanitizeShellTheme } from '../../shared/shell-themes';

export const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000; // 1 hour

export const authRoutes = new Hono<AppContext>();

authRoutes.get('/config', async (c) => {
  const publicSignupsEnabled = c.env.OPS_DB
    ? await getAppConfig(c.env.OPS_DB, 'features.public_signups_enabled', c.env.CACHE_KV)
    : true;
  return c.json({
    publicSignupsEnabled: Boolean(publicSignupsEnabled),
    turnstileSiteKey: (c.env.TURNSTILE_SITE_KEY || '').trim() || null,
    supportEmail: (c.env.SUPPORT_EMAIL || 'support@wellspring.app').trim(),
  });
});

authRoutes.post('/register', async (c) => {
  const ip = getClientIp(c);
  const rl = await enforceRateLimit({
    scope: 'auth:register',
    key: ip,
    maxRequests: 5,
    windowSec: 15 * 60,
    binding: c.env.RATE_LIMIT_AUTH,
    kv: c.env.CACHE_KV,
  });
  if (!rl.allowed) {
    c.header('Retry-After', String(rl.retryAfterSec));
    return c.json({ error: 'Too many signup attempts. Please try again shortly.' }, 429);
  }

  const publicSignupsEnabled = c.env.OPS_DB
    ? await getAppConfig(c.env.OPS_DB, 'features.public_signups_enabled', c.env.CACHE_KV)
    : true;
  if (!publicSignupsEnabled) {
    return c.json(
      { error: 'New account registrations are currently paused. Please check back later.' },
      403
    );
  }

  const body = await c.req
    .json<{
      email?: string;
      username?: string;
      password?: string;
      turnstileToken?: string;
      'cf-turnstile-response'?: string;
    }>()
    .catch(
      () =>
        ({} as {
          email?: string;
          username?: string;
          password?: string;
          turnstileToken?: string;
          'cf-turnstile-response'?: string;
        })
    );

  const turnstile = await verifyTurnstileToken(c.env, {
    token: body.turnstileToken ?? body['cf-turnstile-response'],
    expectedAction: 'signup',
    remoteIp: ip,
  });
  if (!turnstile.ok) {
    return c.json({ error: 'Bot verification failed. Please complete the challenge and try again.' }, 403);
  }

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
    `INSERT INTO users (id, email, username, password_hash, password_salt, is_admin, preferences_json, last_login_at, last_active_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(id, email, username, hash, salt, isAdmin ? 1 : 0, preferencesJson, now, now, now)
    .run();

  await createSession(c, id);

  return c.json(
    {
      user: {
        id,
        email,
        username,
        handle: null,
        bio: null,
        profilePublic: true,
        profileShowBlogroll: false,
        profileShowStarred: false,
        profileShowStats: false,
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
  const ip = getClientIp(c);
  const rl = await enforceRateLimit({
    scope: 'auth:login',
    key: ip,
    maxRequests: 15,
    windowSec: 15 * 60,
    binding: c.env.RATE_LIMIT_AUTH,
    kv: c.env.CACHE_KV,
  });
  if (!rl.allowed) {
    c.header('Retry-After', String(rl.retryAfterSec));
    return c.json({ error: 'Too many sign-in attempts. Please wait a few minutes and try again.' }, 429);
  }

  const body = await c.req.json<{ email?: string; password?: string }>().catch(() => ({} as { email?: string; password?: string }));
  const email = (body.email || '').trim().toLowerCase();
  const password = body.password || '';

  if (!email || !password) {
    return c.json({ error: 'Email and password are required.' }, 400);
  }

  const row = await c.env.DB.prepare(
    `SELECT id, email, username, handle, bio,
            profile_public, profile_show_blogroll, profile_show_starred, profile_show_stats,
            password_hash, password_salt, is_admin, plan, plan_status, plan_expires_at, preferences_json, last_active_at, created_at
     FROM users WHERE email = ?`
  )
    .bind(email)
    .first<{
      id: string;
      email: string;
      username: string;
      handle: string | null;
      bio: string | null;
      profile_public: number;
      profile_show_blogroll: number;
      profile_show_starred: number;
      profile_show_stats: number;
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
  await c.env.DB.prepare('UPDATE users SET last_login_at = ?, last_active_at = ? WHERE id = ?')
    .bind(now, now, row.id)
    .run();
  if (row.last_active_at === null || now - row.last_active_at >= DORMANT_USER_THRESHOLD_MS) {
    await wakeUserFeeds(c.env.DB, row.id, getPlanLimits(effectivePlan).cronPollIntervalMs, now);
  }

  await createSession(c, row.id);

  return c.json({
    user: {
      id: row.id,
      email: row.email,
      username: row.username,
      handle: row.handle ?? null,
      bio: row.bio ?? null,
      profilePublic: row.profile_public !== 0,
      profileShowBlogroll: Boolean(row.profile_show_blogroll),
      profileShowStarred: Boolean(row.profile_show_starred),
      profileShowStats: Boolean(row.profile_show_stats),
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
  merged.shellTheme = sanitizeShellTheme(merged.shellTheme);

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
    greaderEndpointUrl: `${origin}/api/greader`,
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
    greaderEndpointUrl: `${origin}/api/greader`,
    email: user.email,
    password: rawPassword,
  });
});

authRoutes.delete('/fever', requireAuth, async (c) => {
  const user = c.get('user');
  await c.env.DB.prepare('UPDATE users SET fever_api_key = NULL WHERE id = ?').bind(user.id).run();
  return c.json({ enabled: false });
});

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateProfileUpdate(input: {
  currentEmail: string;
  currentUsername: string;
  username?: string;
  email?: string;
  currentPassword?: string;
}):
  | { ok: true; username: string; email: string; emailChanged: boolean }
  | { ok: false; error: string } {
  const username =
    input.username !== undefined ? input.username.trim() : input.currentUsername;
  const email =
    input.email !== undefined ? input.email.trim().toLowerCase() : input.currentEmail;

  if (username.length < 2 || username.length > 40) {
    return { ok: false, error: 'Display name must be between 2 and 40 characters.' };
  }
  if (!email || !EMAIL_RE.test(email)) {
    return { ok: false, error: 'Please enter a valid email address.' };
  }
  const emailChanged = email !== input.currentEmail.toLowerCase();
  if (emailChanged && !(input.currentPassword || '').trim()) {
    return { ok: false, error: 'Current password is required to change your email address.' };
  }
  return { ok: true, username, email, emailChanged };
}

export function validatePasswordChange(input: {
  currentPassword?: string;
  newPassword?: string;
}): { ok: true; currentPassword: string; newPassword: string } | { ok: false; error: string } {
  const currentPassword = input.currentPassword || '';
  const newPassword = input.newPassword || '';
  if (!currentPassword) {
    return { ok: false, error: 'Current password is required.' };
  }
  if (newPassword.length < 8) {
    return { ok: false, error: 'New password must be at least 8 characters.' };
  }
  if (newPassword.length > 128) {
    return { ok: false, error: 'New password must be 128 characters or fewer.' };
  }
  if (newPassword === currentPassword) {
    return { ok: false, error: 'New password must be different from your current password.' };
  }
  return { ok: true, currentPassword, newPassword };
}

// Update display name and/or email address
authRoutes.patch('/profile', requireAuth, async (c) => {
  const user = c.get('user');
  const body = await c.req
    .json<{ username?: string; email?: string; currentPassword?: string }>()
    .catch(() => ({} as { username?: string; email?: string; currentPassword?: string }));

  const validation = validateProfileUpdate({
    currentEmail: user.email,
    currentUsername: user.username,
    username: body.username,
    email: body.email,
    currentPassword: body.currentPassword,
  });
  if (!validation.ok) {
    return c.json({ error: validation.error }, 400);
  }

  let feverReset = false;

  if (validation.emailChanged) {
    const creds = await c.env.DB.prepare(
      'SELECT password_hash, password_salt, fever_api_key FROM users WHERE id = ?'
    )
      .bind(user.id)
      .first<{
        password_hash: string;
        password_salt: string;
        fever_api_key: string | null;
      }>();

    if (!creds) {
      return c.json({ error: 'Account not found.' }, 404);
    }

    const valid = await verifyPassword(
      body.currentPassword || '',
      creds.password_hash,
      creds.password_salt
    );
    if (!valid) {
      return c.json({ error: 'Current password is incorrect.' }, 401);
    }

    const conflict = await c.env.DB.prepare('SELECT id FROM users WHERE email = ? AND id != ?')
      .bind(validation.email, user.id)
      .first();
    if (conflict) {
      return c.json({ error: 'An account with this email already exists.' }, 409);
    }

    // Fever API keys are md5(email:password), so changing email invalidates the existing key.
    if (creds.fever_api_key) {
      feverReset = true;
    }

    await c.env.DB.prepare(
      'UPDATE users SET username = ?, email = ?, fever_api_key = NULL WHERE id = ?'
    )
      .bind(validation.username, validation.email, user.id)
      .run();
  } else {
    await c.env.DB.prepare('UPDATE users SET username = ? WHERE id = ?')
      .bind(validation.username, user.id)
      .run();
  }

  const updatedUser = {
    ...user,
    username: validation.username,
    email: validation.email,
    isAdmin: user.isAdmin || isEmailInAdminAllowlist(validation.email, c.env.ADMIN_EMAILS),
  };

  return c.json({ user: updatedUser, feverReset });
});

// Change account password (invalidates other sessions while keeping current session)
authRoutes.post('/password', requireAuth, async (c) => {
  const user = c.get('user');
  const sessionId = c.get('sessionId');
  const body = await c.req
    .json<{ currentPassword?: string; newPassword?: string }>()
    .catch(() => ({} as { currentPassword?: string; newPassword?: string }));

  const validation = validatePasswordChange(body);
  if (!validation.ok) {
    return c.json({ error: validation.error }, 400);
  }

  const creds = await c.env.DB.prepare(
    'SELECT password_hash, password_salt FROM users WHERE id = ?'
  )
    .bind(user.id)
    .first<{ password_hash: string; password_salt: string }>();

  if (!creds) {
    return c.json({ error: 'Account not found.' }, 404);
  }

  const valid = await verifyPassword(
    validation.currentPassword,
    creds.password_hash,
    creds.password_salt
  );
  if (!valid) {
    return c.json({ error: 'Current password is incorrect.' }, 401);
  }

  const { hash, salt } = await hashPassword(validation.newPassword);
  await c.env.DB.prepare('UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?')
    .bind(hash, salt, user.id)
    .run();

  if (sessionId) {
    await c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?')
      .bind(user.id, sessionId)
      .run();
  }

  return c.json({ ok: true });
});

const HANDLE_RE = /^[a-z0-9][a-z0-9_-]{2,23}$/;
const RESERVED_HANDLES = new Set([
  'admin',
  'api',
  'settings',
  'preferences',
  'pricing',
  'login',
  'signup',
  'signin',
  'register',
  'logout',
  'home',
  'demo',
  'all',
  'dashboard',
  'starred',
  'read-later',
  'folder',
  'feed',
  'tag',
  'search',
  'u',
  'user',
  'users',
  'wellspring',
  'support',
  'help',
  'about',
  'privacy',
  'terms',
]);

export function validatePublicProfileUpdate(input: {
  handle?: string | null;
  bio?: string | null;
  profilePublic?: boolean;
  profileShowBlogroll?: boolean;
  profileShowStarred?: boolean;
  profileShowStats?: boolean;
  current: {
    handle: string | null;
    bio: string | null;
    profilePublic: boolean;
    profileShowBlogroll: boolean;
    profileShowStarred: boolean;
    profileShowStats: boolean;
  };
}):
  | {
      ok: true;
      handle: string | null;
      bio: string | null;
      profilePublic: boolean;
      profileShowBlogroll: boolean;
      profileShowStarred: boolean;
      profileShowStats: boolean;
    }
  | { ok: false; error: string } {
  let handle = input.current.handle;
  if (input.handle !== undefined) {
    const raw = (input.handle || '').trim().replace(/^@+/, '').toLowerCase();
    if (!raw) {
      handle = null;
    } else {
      if (!HANDLE_RE.test(raw)) {
        return {
          ok: false,
          error:
            'Handle must be 3–24 characters using lowercase letters, numbers, hyphens, or underscores, and start with a letter or number.',
        };
      }
      if (RESERVED_HANDLES.has(raw)) {
        return { ok: false, error: 'This @handle is reserved. Please choose another.' };
      }
      handle = raw;
    }
  }

  let bio = input.current.bio;
  if (input.bio !== undefined) {
    const trimmedBio = (input.bio || '').trim();
    if (trimmedBio.length > 240) {
      return { ok: false, error: 'Bio must be 240 characters or fewer.' };
    }
    bio = trimmedBio || null;
  }

  const profilePublic =
    input.profilePublic !== undefined ? Boolean(input.profilePublic) : input.current.profilePublic;
  const profileShowBlogroll =
    input.profileShowBlogroll !== undefined
      ? Boolean(input.profileShowBlogroll)
      : input.current.profileShowBlogroll;
  const profileShowStarred =
    input.profileShowStarred !== undefined
      ? Boolean(input.profileShowStarred)
      : input.current.profileShowStarred;
  const profileShowStats =
    input.profileShowStats !== undefined
      ? Boolean(input.profileShowStats)
      : input.current.profileShowStats;

  return {
    ok: true,
    handle,
    bio,
    profilePublic,
    profileShowBlogroll,
    profileShowStarred,
    profileShowStats,
  };
}

// Update @handle, bio, and public profile visibility toggles
authRoutes.patch('/public-profile', requireAuth, async (c) => {
  const user = c.get('user');
  const body = await c.req
    .json<{
      handle?: string | null;
      bio?: string | null;
      profilePublic?: boolean;
      profileShowBlogroll?: boolean;
      profileShowStarred?: boolean;
      profileShowStats?: boolean;
    }>()
    .catch(() => ({}));

  const validation = validatePublicProfileUpdate({
    ...body,
    current: {
      handle: user.handle,
      bio: user.bio,
      profilePublic: user.profilePublic,
      profileShowBlogroll: user.profileShowBlogroll,
      profileShowStarred: user.profileShowStarred,
      profileShowStats: user.profileShowStats,
    },
  });

  if (!validation.ok) {
    return c.json({ error: validation.error }, 400);
  }

  if (validation.handle && validation.handle !== user.handle) {
    const taken = await c.env.DB.prepare('SELECT id FROM users WHERE handle = ? AND id != ?')
      .bind(validation.handle, user.id)
      .first();
    if (taken) {
      return c.json({ error: `@${validation.handle} is already taken.` }, 409);
    }
  }

  await c.env.DB.prepare(
    `UPDATE users
     SET handle = ?, bio = ?, profile_public = ?, profile_show_blogroll = ?, profile_show_starred = ?, profile_show_stats = ?
     WHERE id = ?`
  )
    .bind(
      validation.handle,
      validation.bio,
      validation.profilePublic ? 1 : 0,
      validation.profileShowBlogroll ? 1 : 0,
      validation.profileShowStarred ? 1 : 0,
      validation.profileShowStats ? 1 : 0,
      user.id
    )
    .run();

  if (user.handle) {
    await kvDelete(c.env.CACHE_KV, CACHE_KEYS.publicProfile(user.handle));
  }
  if (validation.handle && validation.handle !== user.handle) {
    await kvDelete(c.env.CACHE_KV, CACHE_KEYS.publicProfile(validation.handle));
  }

  return c.json({
    user: {
      ...user,
      handle: validation.handle,
      bio: validation.bio,
      profilePublic: validation.profilePublic,
      profileShowBlogroll: validation.profileShowBlogroll,
      profileShowStarred: validation.profileShowStarred,
      profileShowStats: validation.profileShowStats,
    },
  });
});

authRoutes.post('/forgot-password', async (c) => {
  const ip = getClientIp(c);
  const rl = await enforceRateLimit({
    scope: 'auth:forgot',
    key: ip,
    maxRequests: 5,
    windowSec: 15 * 60,
    binding: c.env.RATE_LIMIT_AUTH,
    kv: c.env.CACHE_KV,
  });
  if (!rl.allowed) {
    c.header('Retry-After', String(rl.retryAfterSec));
    return c.json({ error: 'Too many password reset requests. Please try again shortly.' }, 429);
  }

  const body = await c.req
    .json<{ email?: string }>()
    .catch(() => ({} as { email?: string }));
  const email = (body.email || '').trim().toLowerCase();

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return c.json({ error: 'Please enter a valid email address.' }, 400);
  }

  // Always return a generic response so callers cannot enumerate registered emails
  const genericMessage =
    "If an account exists for that email address, we've sent a password reset link.";

  const userRow = await c.env.DB.prepare('SELECT id, email, username FROM users WHERE email = ?')
    .bind(email)
    .first<{ id: string; email: string; username: string }>();

  if (!userRow) {
    return c.json({ ok: true, message: genericMessage });
  }

  const rawToken = generateToken(32);
  const tokenHash = await sha256Hex(rawToken);
  const now = Date.now();
  const expiresAt = now + PASSWORD_RESET_TTL_MS;

  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM password_reset_tokens WHERE user_id = ?').bind(userRow.id),
    c.env.DB.prepare(
      'INSERT INTO password_reset_tokens (id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
    ).bind(tokenHash, userRow.id, expiresAt, now),
  ]);

  const origin = new URL(c.req.url).origin;
  const resetUrl = `${origin}/reset-password?token=${encodeURIComponent(rawToken)}`;

  await sendPasswordResetEmail(c.env, {
    to: userRow.email,
    username: userRow.username,
    resetUrl,
    expiresInMinutes: Math.round(PASSWORD_RESET_TTL_MS / 60_000),
  });

  return c.json({ ok: true, message: genericMessage });
});

authRoutes.post('/reset-password', async (c) => {
  const ip = getClientIp(c);
  const rl = await enforceRateLimit({
    scope: 'auth:reset',
    key: ip,
    maxRequests: 10,
    windowSec: 15 * 60,
    binding: c.env.RATE_LIMIT_AUTH,
    kv: c.env.CACHE_KV,
  });
  if (!rl.allowed) {
    c.header('Retry-After', String(rl.retryAfterSec));
    return c.json({ error: 'Too many reset attempts. Please try again shortly.' }, 429);
  }

  const body = await c.req
    .json<{ token?: string; newPassword?: string }>()
    .catch(() => ({} as { token?: string; newPassword?: string }));

  const rawToken = (body.token || '').trim();
  const newPassword = body.newPassword || '';

  if (!rawToken || rawToken.length < 32 || rawToken.length > 256) {
    return c.json({ error: 'This password reset link is invalid or has expired.' }, 400);
  }
  if (newPassword.length < 8) {
    return c.json({ error: 'New password must be at least 8 characters.' }, 400);
  }

  const tokenHash = await sha256Hex(rawToken);
  const now = Date.now();

  const tokenRow = await c.env.DB.prepare(
    'SELECT id, user_id FROM password_reset_tokens WHERE id = ? AND used_at IS NULL AND expires_at > ?'
  )
    .bind(tokenHash, now)
    .first<{ id: string; user_id: string }>();

  if (!tokenRow) {
    return c.json({ error: 'This password reset link is invalid or has expired.' }, 400);
  }

  // Atomically claim the single-use token so concurrent replays cannot succeed
  const claim = await c.env.DB.prepare(
    'UPDATE password_reset_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL AND expires_at > ?'
  )
    .bind(now, tokenHash, now)
    .run();

  if (Number(claim.meta?.changes ?? 0) === 0) {
    return c.json({ error: 'This password reset link has already been used.' }, 400);
  }

  const userRow = await c.env.DB.prepare(
    `SELECT id, email, username, handle, bio,
            profile_public, profile_show_blogroll, profile_show_starred, profile_show_stats,
            is_admin, plan, plan_status, plan_expires_at, preferences_json, created_at
     FROM users WHERE id = ?`
  )
    .bind(tokenRow.user_id)
    .first<{
      id: string;
      email: string;
      username: string;
      handle: string | null;
      bio: string | null;
      profile_public: number;
      profile_show_blogroll: number;
      profile_show_starred: number;
      profile_show_stats: number;
      is_admin: number;
      plan: string;
      plan_status: string;
      plan_expires_at: number | null;
      preferences_json: string;
      created_at: number;
    }>();

  if (!userRow) {
    return c.json({ error: 'Account not found.' }, 404);
  }

  const { hash, salt } = await hashPassword(newPassword);

  await c.env.DB.batch([
    c.env.DB.prepare(
      'UPDATE users SET password_hash = ?, password_salt = ?, last_login_at = ?, last_active_at = ? WHERE id = ?'
    ).bind(hash, salt, now, now, userRow.id),
    c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userRow.id),
    c.env.DB.prepare('DELETE FROM password_reset_tokens WHERE user_id = ? AND id != ?').bind(
      userRow.id,
      tokenHash
    ),
  ]);

  await createSession(c, userRow.id);

  const effectivePlan = resolveEffectivePlan(
    userRow.plan,
    userRow.plan_status,
    userRow.plan_expires_at,
    now
  );

  return c.json({
    ok: true,
    user: {
      id: userRow.id,
      email: userRow.email,
      username: userRow.username,
      handle: userRow.handle ?? null,
      bio: userRow.bio ?? null,
      profilePublic: userRow.profile_public !== 0,
      profileShowBlogroll: Boolean(userRow.profile_show_blogroll),
      profileShowStarred: Boolean(userRow.profile_show_starred),
      profileShowStats: Boolean(userRow.profile_show_stats),
      isAdmin: Boolean(userRow.is_admin) || isEmailInAdminAllowlist(userRow.email, c.env.ADMIN_EMAILS),
      plan: effectivePlan,
      planStatus: normalizePlanStatus(userRow.plan_status),
      planExpiresAt: userRow.plan_expires_at,
      preferences: parsePreferences(userRow.preferences_json),
      createdAt: userRow.created_at,
    },
    devPlanSwitchEnabled: c.env.ALLOW_DEV_PLAN_SWITCH === 'true',
  });
});

authRoutes.delete('/account', requireAuth, async (c) => {
  const user = c.get('user');
  const body = await c.req
    .json<{ password?: string; confirmText?: string }>()
    .catch(() => ({} as { password?: string; confirmText?: string }));

  const password = body.password || '';
  const confirmText = (body.confirmText || '').trim();

  if (confirmText !== 'DELETE') {
    return c.json({ error: 'Please type DELETE to confirm permanent account deletion.' }, 400);
  }
  if (!password) {
    return c.json({ error: 'Please enter your current password to confirm.' }, 400);
  }

  const row = await c.env.DB.prepare(
    'SELECT password_hash, password_salt, handle FROM users WHERE id = ?'
  )
    .bind(user.id)
    .first<{ password_hash: string; password_salt: string; handle: string | null }>();

  if (!row) {
    return c.json({ error: 'Account not found.' }, 404);
  }

  const valid = await verifyPassword(password, row.password_hash, row.password_salt);
  if (!valid) {
    return c.json({ error: 'Current password is incorrect.' }, 400);
  }

  // Cascade deletes sessions, password_reset_tokens, subscriptions, folders, tags, rules, user_articles, saved_searches
  await c.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(user.id).run();

  // Remove user-identifiable telemetry rows from ANALYTICS_DB (shared feeds/articles stay intact)
  if (c.env.ANALYTICS_DB) {
    try {
      await c.env.ANALYTICS_DB.batch([
        c.env.ANALYTICS_DB.prepare('DELETE FROM telemetry_events WHERE user_id = ?').bind(user.id),
        c.env.ANALYTICS_DB.prepare('DELETE FROM article_user_engagement WHERE user_id = ?').bind(user.id),
      ]);
    } catch {
      // Non-fatal if analytics tables are unavailable in minimal test environments
    }
  }

  if (row.handle) {
    await kvDelete(c.env.CACHE_KV, CACHE_KEYS.publicProfile(row.handle));
  }

  await destroySession(c);
  return c.json({ ok: true });
});
