import { Hono } from 'hono';
import type { AppContext } from '../env';
import {
  createSession,
  destroySession,
  generateId,
  getSessionUser,
  hashPassword,
  parsePreferences,
  requireAuth,
  verifyPassword,
} from '../auth';
import { DEFAULT_PREFERENCES, type UserPreferences } from '../../shared/types';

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

  await c.env.DB.prepare(
    `INSERT INTO users (id, email, username, password_hash, password_salt, preferences_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(id, email, username, hash, salt, preferencesJson, now)
    .run();

  await createSession(c, id);

  return c.json(
    {
      user: {
        id,
        email,
        username,
        preferences: DEFAULT_PREFERENCES,
        createdAt: now,
      },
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
    'SELECT id, email, username, password_hash, password_salt, preferences_json, created_at FROM users WHERE email = ?'
  )
    .bind(email)
    .first<{
      id: string;
      email: string;
      username: string;
      password_hash: string;
      password_salt: string;
      preferences_json: string;
      created_at: number;
    }>();

  if (!row) {
    return c.json({ error: 'Invalid email or password.' }, 401);
  }

  const valid = await verifyPassword(password, row.password_hash, row.password_salt);
  if (!valid) {
    return c.json({ error: 'Invalid email or password.' }, 401);
  }

  await createSession(c, row.id);

  return c.json({
    user: {
      id: row.id,
      email: row.email,
      username: row.username,
      preferences: parsePreferences(row.preferences_json),
      createdAt: row.created_at,
    },
  });
});

authRoutes.post('/logout', async (c) => {
  await destroySession(c);
  return c.json({ ok: true });
});

authRoutes.get('/me', async (c) => {
  const session = await getSessionUser(c);
  if (!session) {
    return c.json({ user: null });
  }
  return c.json({ user: session.user });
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
  merged.fontSize = Math.max(13, Math.min(22, Number(merged.fontSize) || 16));
  merged.columnListWidth = Math.max(260, Math.min(760, Math.round(Number(merged.columnListWidth) || 400)));

  await c.env.DB.prepare('UPDATE users SET preferences_json = ? WHERE id = ?')
    .bind(JSON.stringify(merged), user.id)
    .run();

  return c.json({ preferences: merged });
});
