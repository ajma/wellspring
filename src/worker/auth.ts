import type { Context, Next } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { AppContext } from './env';
import {
  DEFAULT_PREFERENCES,
  getPlanLimits,
  normalizePlanStatus,
  resolveEffectivePlan,
  type User,
  type UserPreferences,
} from '../shared/types';
import { DORMANT_USER_THRESHOLD_MS, wakeUserFeeds } from './feeds-service';
import { sanitizeShellTheme } from '../shared/shell-themes';

const SESSION_COOKIE = 'wellspring_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const USER_ACTIVITY_TOUCH_INTERVAL_MS = 15 * 60 * 1000; // Throttle last_active_at writes to 15m
const PBKDF2_ITERATIONS = 100_000;

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function fromHex(hex: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(new ArrayBuffer(hex.length / 2));
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export function generateId(): string {
  return crypto.randomUUID();
}

export function generateToken(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return toHex(bytes);
}

export async function sha256Hex(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return toHex(new Uint8Array(digest));
}

export async function hashPassword(password: string, existingSaltHex?: string): Promise<{ hash: string; salt: string }> {
  const saltBytes: Uint8Array<ArrayBuffer> = existingSaltHex
    ? fromHex(existingSaltHex)
    : crypto.getRandomValues(new Uint8Array(new ArrayBuffer(16)));
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return {
    hash: toHex(new Uint8Array(derived)),
    salt: toHex(saltBytes),
  };
}

export async function verifyPassword(password: string, storedHash: string, storedSalt: string): Promise<boolean> {
  const { hash } = await hashPassword(password, storedSalt);
  if (hash.length !== storedHash.length) return false;
  let diff = 0;
  for (let i = 0; i < hash.length; i++) {
    diff |= hash.charCodeAt(i) ^ storedHash.charCodeAt(i);
  }
  return diff === 0;
}

export function parsePreferences(raw: string | null | undefined): UserPreferences {
  if (!raw) return { ...DEFAULT_PREFERENCES, shellTheme: { ...DEFAULT_PREFERENCES.shellTheme } };
  try {
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    return {
      ...DEFAULT_PREFERENCES,
      ...parsed,
      shellTheme: sanitizeShellTheme(parsed.shellTheme),
    };
  } catch {
    return { ...DEFAULT_PREFERENCES, shellTheme: { ...DEFAULT_PREFERENCES.shellTheme } };
  }
}

export async function createSession(c: Context<AppContext>, userId: string): Promise<string> {
  const rawToken = generateToken(32);
  const tokenHash = await sha256Hex(rawToken);
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;

  await c.env.DB.prepare(
    'INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
  )
    .bind(tokenHash, userId, expiresAt, now)
    .run();

  const isSecure = new URL(c.req.url).protocol === 'https:';
  setCookie(c, SESSION_COOKIE, rawToken, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: isSecure,
    path: '/',
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });

  return tokenHash;
}

export async function destroySession(c: Context<AppContext>): Promise<void> {
  const rawToken = getCookie(c, SESSION_COOKIE);
  if (rawToken) {
    const tokenHash = await sha256Hex(rawToken);
    await c.env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(tokenHash).run();
  }
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
}

export function isEmailInAdminAllowlist(email: string, allowlist: string | undefined): boolean {
  if (!allowlist) return false;
  const normalized = email.trim().toLowerCase();
  return allowlist
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean)
    .includes(normalized);
}

export async function getSessionUser(c: Context<AppContext>): Promise<{ user: User; sessionId: string } | null> {
  const rawToken = getCookie(c, SESSION_COOKIE);
  if (!rawToken) return null;

  const tokenHash = await sha256Hex(rawToken);
  const now = Date.now();

  const row = await c.env.DB.prepare(
    `SELECT s.id AS session_id, s.expires_at, u.id, u.email, u.username, u.handle, u.bio,
            u.profile_public, u.profile_show_blogroll, u.profile_show_starred, u.profile_show_stats,
            u.is_admin, u.plan, u.plan_status, u.plan_expires_at, u.preferences_json, u.last_active_at, u.created_at
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.id = ? AND s.expires_at > ?`
  )
    .bind(tokenHash, now)
    .first<{
      session_id: string;
      expires_at: number;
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
      last_active_at: number | null;
      created_at: number;
    }>();

  if (!row) return null;

  const effectivePlan = resolveEffectivePlan(row.plan, row.plan_status, row.plan_expires_at, now);

  // Throttled user activity tracking + dormant-user feed wake-up
  if (row.last_active_at === null || now - row.last_active_at >= USER_ACTIVITY_TOUCH_INTERVAL_MS) {
    const returningFromDormancy =
      row.last_active_at !== null && now - row.last_active_at >= DORMANT_USER_THRESHOLD_MS;
    const touchPromise = (async () => {
      try {
        await c.env.DB.prepare('UPDATE users SET last_active_at = ? WHERE id = ?')
          .bind(now, row.id)
          .run();
        if (returningFromDormancy) {
          await wakeUserFeeds(c.env.DB, row.id, getPlanLimits(effectivePlan).cronPollIntervalMs, now);
        }
      } catch {
        // Non-critical telemetry/priority update
      }
    })();
    try {
      c.executionCtx.waitUntil(touchPromise);
    } catch {
      await touchPromise;
    }
  }

  return {
    sessionId: row.session_id,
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
  };
}

export async function requireAuth(c: Context<AppContext>, next: Next): Promise<Response | void> {
  const session = await getSessionUser(c);
  if (!session) {
    return c.json({ error: 'Authentication required' }, 401);
  }
  c.set('user', session.user);
  c.set('sessionId', session.sessionId);
  await next();
}

export async function requireAdmin(c: Context<AppContext>, next: Next): Promise<Response | void> {
  const session = await getSessionUser(c);
  if (!session) {
    return c.json({ error: 'Authentication required' }, 401);
  }
  if (!session.user.isAdmin) {
    return c.json({ error: 'Admin access required' }, 403);
  }
  c.set('user', session.user);
  c.set('sessionId', session.sessionId);
  await next();
}
