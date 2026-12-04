import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getReaderPeriod } from '../src/worker/reader-key';
import { hashPassword, sha256Hex } from '../src/worker/auth';
import { authRoutes } from '../src/worker/routes/auth';
import { adminRoutes } from '../src/worker/routes/admin';
import { enforceRateLimit, resetMemoryRateLimits, verifyTurnstileToken } from '../src/worker/security';
import { DEFAULT_PREFERENCES } from '../src/shared/types';
import type { EmailSendBinding, Env } from '../src/worker/env';

interface MockUser {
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
  discount_percent: number;
  preferences_json: string;
  last_login_at: number | null;
  last_active_at: number | null;
  created_at: number;
}

interface MockResetToken {
  id: string;
  user_id: string;
  expires_at: number;
  used_at: number | null;
  created_at: number;
}

interface MockSession {
  id: string;
  user_id: string;
  expires_at: number;
  created_at: number;
}

function createMockKv() {
  const store = new Map<string, string>();
  const kv = {
    async get(key: string) {
      return store.get(key) ?? null;
    },
    async put(key: string, value: string) {
      store.set(key, value);
    },
    async delete(key: string) {
      store.delete(key);
    },
  } as unknown as KVNamespace;
  return { kv, store };
}

function createAuthHarness(opts?: {
  publicSignupsEnabled?: boolean;
  turnstileSecret?: string;
  turnstileHostnames?: string;
}) {
  const users = new Map<string, MockUser>();
  const sessions = new Map<string, MockSession>();
  const resetTokens = new Map<string, MockResetToken>();
  const analyticsDeletes: Array<{ sql: string; args: unknown[] }> = [];
  const sentEmails: Array<Parameters<EmailSendBinding['send']>[0]> = [];
  const { kv, store: kvStore } = createMockKv();

  const makeStmt = (sql: string, dbKind: 'core' | 'ops' | 'analytics') => {
    let binds: unknown[] = [];
    const stmt = {
      bind(...args: unknown[]) {
        binds = args;
        return stmt;
      },
      async first() {
        if (dbKind === 'core') {
          if (sql.includes('FROM sessions s') && sql.includes('JOIN users u')) {
            const sess = sessions.get(String(binds[0]));
            if (!sess || sess.expires_at <= Number(binds[1])) return null;
            const u = users.get(sess.user_id);
            if (!u) return null;
            return { session_id: sess.id, expires_at: sess.expires_at, ...u };
          }
          if (sql.includes('FROM users WHERE email = ?')) {
            const email = String(binds[0]);
            for (const u of users.values()) {
              if (u.email === email) return u;
            }
            return null;
          }
          if (sql.includes('FROM users WHERE id = ?')) {
            return users.get(String(binds[0])) ?? null;
          }
          if (sql.includes('FROM password_reset_tokens WHERE id = ?')) {
            const tok = resetTokens.get(String(binds[0]));
            if (!tok || tok.used_at !== null || tok.expires_at <= Number(binds[1])) return null;
            return tok;
          }
        }
        return null;
      },
      async all() {
        if (dbKind === 'ops' && sql.includes('FROM app_config')) {
          const rows =
            opts?.publicSignupsEnabled === false
              ? [{ key: 'features.public_signups_enabled', value_json: 'false', updated_at: Date.now(), updated_by_email: 'admin@example.com' }]
              : [];
          return { results: rows };
        }
        if (dbKind === 'core' && sql.includes('FROM users u')) {
          const results = Array.from(users.values()).map((u) => ({
            ...u,
            feeds_count: 0,
            folders_count: 0,
            tags_count: 0,
            rules_count: 0,
            starred_count: 0,
            active_sessions: Array.from(sessions.values()).filter((s) => s.user_id === u.id).length,
            extractions_today: 0,
          }));
          return { results };
        }
        return { results: [] };
      },
      async run() {
        if (dbKind === 'analytics') {
          if (sql.trim().startsWith('DELETE')) {
            analyticsDeletes.push({ sql, args: [...binds] });
          }
          return { success: true, meta: { changes: 1 } };
        }

        if (sql.startsWith('INSERT INTO users')) {
          const [id, email, username, password_hash, password_salt, is_admin, preferences_json, last_login_at, last_active_at, created_at] =
            binds;
          users.set(String(id), {
            id: String(id),
            email: String(email),
            username: String(username),
            handle: null,
            bio: null,
            profile_public: 1,
            profile_show_blogroll: 0,
            profile_show_starred: 0,
            profile_show_stats: 0,
            password_hash: String(password_hash),
            password_salt: String(password_salt),
            is_admin: Number(is_admin),
            plan: 'free',
            plan_status: 'active',
            plan_expires_at: null,
            discount_percent: 0,
            preferences_json: String(preferences_json),
            last_login_at: Number(last_login_at),
            last_active_at: Number(last_active_at),
            created_at: Number(created_at),
          });
          return { success: true, meta: { changes: 1 } };
        }
        if (sql.startsWith('INSERT INTO sessions')) {
          const [id, user_id, expires_at, created_at] = binds;
          sessions.set(String(id), {
            id: String(id),
            user_id: String(user_id),
            expires_at: Number(expires_at),
            created_at: Number(created_at),
          });
          return { success: true, meta: { changes: 1 } };
        }
        if (sql.startsWith('DELETE FROM sessions WHERE id = ?')) {
          const existed = sessions.delete(String(binds[0]));
          return { success: true, meta: { changes: existed ? 1 : 0 } };
        }
        if (sql.startsWith('DELETE FROM sessions WHERE user_id = ?')) {
          let changes = 0;
          for (const [sid, s] of sessions) {
            if (s.user_id === String(binds[0])) {
              sessions.delete(sid);
              changes++;
            }
          }
          return { success: true, meta: { changes } };
        }
        if (sql.startsWith('DELETE FROM password_reset_tokens WHERE user_id = ? AND id != ?')) {
          for (const [tid, t] of resetTokens) {
            if (t.user_id === String(binds[0]) && tid !== String(binds[1])) {
              resetTokens.delete(tid);
            }
          }
          return { success: true, meta: { changes: 1 } };
        }
        if (sql.startsWith('DELETE FROM password_reset_tokens WHERE user_id = ?')) {
          for (const [tid, t] of resetTokens) {
            if (t.user_id === String(binds[0])) resetTokens.delete(tid);
          }
          return { success: true, meta: { changes: 1 } };
        }
        if (sql.startsWith('INSERT INTO password_reset_tokens')) {
          const [id, user_id, expires_at, created_at] = binds;
          resetTokens.set(String(id), {
            id: String(id),
            user_id: String(user_id),
            expires_at: Number(expires_at),
            used_at: null,
            created_at: Number(created_at),
          });
          return { success: true, meta: { changes: 1 } };
        }
        if (sql.startsWith('UPDATE password_reset_tokens SET used_at = ?')) {
          const [usedAt, id, now] = binds;
          const tok = resetTokens.get(String(id));
          if (!tok || tok.used_at !== null || tok.expires_at <= Number(now)) {
            return { success: true, meta: { changes: 0 } };
          }
          tok.used_at = Number(usedAt);
          return { success: true, meta: { changes: 1 } };
        }
        if (sql.startsWith('UPDATE users SET password_hash = ?')) {
          const [hash, salt, lastLogin, lastActive, id] = binds;
          const u = users.get(String(id));
          if (u) {
            u.password_hash = String(hash);
            u.password_salt = String(salt);
            u.last_login_at = Number(lastLogin);
            u.last_active_at = Number(lastActive);
          }
          return { success: true, meta: { changes: u ? 1 : 0 } };
        }
        if (sql.startsWith('UPDATE users SET last_login_at = ?')) {
          const [lastLogin, lastActive, id] = binds;
          const u = users.get(String(id));
          if (u) {
            u.last_login_at = Number(lastLogin);
            u.last_active_at = Number(lastActive);
          }
          return { success: true, meta: { changes: u ? 1 : 0 } };
        }
        if (sql.startsWith('DELETE FROM users WHERE id = ?')) {
          const id = String(binds[0]);
          const existed = users.delete(id);
          for (const [sid, s] of sessions) {
            if (s.user_id === id) sessions.delete(sid);
          }
          return { success: true, meta: { changes: existed ? 1 : 0 } };
        }
        return { success: true, meta: { changes: 0 } };
      },
    };
    return stmt;
  };

  const makeDb = (kind: 'core' | 'ops' | 'analytics') =>
    ({
      prepare(sql: string) {
        return makeStmt(sql, kind);
      },
      async batch(stmts: Array<{ run(): Promise<unknown> }>) {
        const out = [];
        for (const s of stmts) out.push(await s.run());
        return out;
      },
    }) as unknown as D1Database;

  const emailBinding: EmailSendBinding = {
    async send(msg) {
      sentEmails.push(msg);
      return { messageId: `msg-${sentEmails.length}` };
    },
  };

  const env: Env = {
    DB: makeDb('core'),
    OPS_DB: makeDb('ops'),
    ANALYTICS_DB: makeDb('analytics'),
    CONTENT_BUCKET: {} as R2Bucket,
    CACHE_KV: kv,
    EMAIL: emailBinding,
    EMAIL_FROM: 'noreply@wellspring.app',
    TURNSTILE_SECRET: opts?.turnstileSecret,
    TURNSTILE_HOSTNAMES: opts?.turnstileHostnames,
  };

  async function seedUser(params: {
    id: string;
    email: string;
    password: string;
    username?: string;
    isAdmin?: boolean;
    handle?: string | null;
    lastLoginAt?: number | null;
  }) {
    const { hash, salt } = await hashPassword(params.password);
    const now = Date.now() - 10_000;
    users.set(params.id, {
      id: params.id,
      email: params.email,
      username: params.username ?? 'Tester',
      handle: params.handle ?? null,
      bio: null,
      profile_public: 1,
      profile_show_blogroll: 0,
      profile_show_starred: 0,
      profile_show_stats: 0,
      password_hash: hash,
      password_salt: salt,
      is_admin: params.isAdmin ? 1 : 0,
      plan: 'free',
      plan_status: 'active',
      plan_expires_at: null,
      discount_percent: 0,
      preferences_json: JSON.stringify(DEFAULT_PREFERENCES),
      last_login_at: params.lastLoginAt ?? null,
      last_active_at: now,
      created_at: now - 86_400_000,
    });
  }

  async function seedSession(rawToken: string, userId: string) {
    const hash = await sha256Hex(rawToken);
    sessions.set(hash, {
      id: hash,
      user_id: userId,
      expires_at: Date.now() + 3_600_000,
      created_at: Date.now(),
    });
    return rawToken;
  }

  return { env, users, sessions, resetTokens, sentEmails, analyticsDeletes, kvStore, seedUser, seedSession };
}

describe('Turnstile verification & rate limiting', () => {
  beforeEach(() => {
    resetMemoryRateLimits();
  });

  it('skips Turnstile when TURNSTILE_SECRET is unset and fails closed when enabled', async () => {
    const skipped = await verifyTurnstileToken({}, { token: '', expectedAction: 'signup' });
    expect(skipped).toEqual({ ok: true, skipped: true });

    const missing = await verifyTurnstileToken(
      { TURNSTILE_SECRET: 'secret-key' },
      { token: '', expectedAction: 'signup' }
    );
    expect(missing.ok).toBe(false);

    const mismatchAction = await verifyTurnstileToken(
      { TURNSTILE_SECRET: 'secret-key', TURNSTILE_HOSTNAMES: 'wellspring.app' },
      {
        token: 'tok-123',
        expectedAction: 'signup',
        fetchImpl: vi.fn(async () =>
          new Response(JSON.stringify({ success: true, action: 'login', hostname: 'wellspring.app' }))
        ) as unknown as typeof fetch,
      }
    );
    expect(mismatchAction).toEqual({ ok: false, reason: 'action_mismatch' });

    const mismatchHost = await verifyTurnstileToken(
      { TURNSTILE_SECRET: 'secret-key', TURNSTILE_HOSTNAMES: 'wellspring.app' },
      {
        token: 'tok-123',
        expectedAction: 'signup',
        fetchImpl: vi.fn(async () =>
          new Response(JSON.stringify({ success: true, action: 'signup', hostname: 'evil.example' }))
        ) as unknown as typeof fetch,
      }
    );
    expect(mismatchHost).toEqual({ ok: false, reason: 'hostname_mismatch' });

    const valid = await verifyTurnstileToken(
      { TURNSTILE_SECRET: 'secret-key', TURNSTILE_HOSTNAMES: 'wellspring.app, staging.wellspring.app' },
      {
        token: 'tok-123',
        expectedAction: 'signup',
        remoteIp: '203.0.113.5',
        fetchImpl: vi.fn(async () =>
          new Response(JSON.stringify({ success: true, action: 'signup', hostname: 'wellspring.app' }))
        ) as unknown as typeof fetch,
      }
    );
    expect(valid).toEqual({ ok: true });
  });

  it('enforces fixed-window rate limits and returns Retry-After metadata', async () => {
    const now = 1_700_000_000_000;
    const { kv } = createMockKv();

    for (let i = 0; i < 3; i++) {
      const r = await enforceRateLimit({
        scope: 'auth:register',
        key: '198.51.100.1',
        maxRequests: 3,
        windowSec: 900,
        kv,
        now,
      });
      expect(r.allowed).toBe(true);
    }

    const blocked = await enforceRateLimit({
      scope: 'auth:register',
      key: '198.51.100.1',
      maxRequests: 3,
      windowSec: 900,
      kv,
      now,
    });
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThan(0);
  });
});

describe('Auth signup gate, password reset, account deletion, and last login tracking', () => {
  beforeEach(() => {
    resetMemoryRateLimits();
  });

  it('blocks new signups with 403 when features.public_signups_enabled is false', async () => {
    const { env } = createAuthHarness({ publicSignupsEnabled: false });

    const cfgRes = await authRoutes.request('/config', {}, env);
    expect(cfgRes.status).toBe(200);
    expect(await cfgRes.json()).toMatchObject({ publicSignupsEnabled: false });

    const res = await authRoutes.request(
      '/register',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '203.0.113.10' },
        body: JSON.stringify({
          email: 'new@example.com',
          username: 'NewUser',
          password: 'password123',
        }),
      },
      env
    );
    expect(res.status).toBe(403);
  });

  it('rejects signup without Turnstile token when TURNSTILE_SECRET is configured', async () => {
    const { env } = createAuthHarness({ turnstileSecret: 'real-secret' });

    const res = await authRoutes.request(
      '/register',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '203.0.113.11' },
        body: JSON.stringify({
          email: 'bot@example.com',
          username: 'BotUser',
          password: 'password123',
        }),
      },
      env
    );
    expect(res.status).toBe(403);
  });

  it('sends a single-use password reset link via Cloudflare Email Service, resets password, revokes prior sessions, and blocks replay', async () => {
    const h = createAuthHarness();
    await h.seedUser({ id: 'u-1', email: 'alice@example.com', password: 'old-password-1', username: 'Alice' });
    await h.seedSession('old-session-tok', 'u-1');

    // Unknown email still returns generic 200 and sends zero emails
    const unknownRes = await authRoutes.request(
      '/forgot-password',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '203.0.113.20' },
        body: JSON.stringify({ email: 'nobody@example.com' }),
      },
      h.env
    );
    expect(unknownRes.status).toBe(200);
    expect(h.sentEmails).toHaveLength(0);

    // Known email triggers transactional email with both HTML + text and reset URL
    const forgotRes = await authRoutes.request(
      '/forgot-password',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '203.0.113.21' },
        body: JSON.stringify({ email: 'alice@example.com' }),
      },
      h.env
    );
    expect(forgotRes.status).toBe(200);
    expect(h.sentEmails).toHaveLength(1);
    expect(h.sentEmails[0].to).toBe('alice@example.com');
    expect(h.sentEmails[0].html).toContain('/reset-password?token=');
    expect(h.sentEmails[0].text).toContain('/reset-password?token=');

    const tokenMatch = String(h.sentEmails[0].text).match(/token=([a-f0-9]+)/);
    expect(tokenMatch?.[1]).toBeTruthy();
    const rawToken = tokenMatch![1];

    // Redeem token once -> updates password, revokes old session, sets last_login_at
    const resetRes = await authRoutes.request(
      '/reset-password',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '203.0.113.21' },
        body: JSON.stringify({ token: rawToken, newPassword: 'new-strong-password' }),
      },
      h.env
    );
    expect(resetRes.status).toBe(200);
    expect(h.sessions.has(await sha256Hex('old-session-tok'))).toBe(false);
    expect(h.users.get('u-1')?.last_login_at).toBeGreaterThan(0);

    // Replaying the same token must fail
    const replayRes = await authRoutes.request(
      '/reset-password',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '203.0.113.21' },
        body: JSON.stringify({ token: rawToken, newPassword: 'another-password' }),
      },
      h.env
    );
    expect(replayRes.status).toBe(400);
  });

  it('requires DELETE confirmation and valid password for self-serve account deletion and wipes user + analytics + cached profile', async () => {
    const h = createAuthHarness();
    await h.seedUser({
      id: 'u-del',
      email: 'delete-me@example.com',
      password: 'my-secret-password',
      handle: 'deleteme',
    });
    await h.seedSession('del-session', 'u-del');
    h.kvStore.set('profile:deleteme', JSON.stringify({ handle: 'deleteme' }));
    // A live reader salt means this account's analytics rows are still resolvable
    h.kvStore.set(`telemetry:readersalt:${getReaderPeriod()}`, 'a'.repeat(64));

    // Wrong confirmation text -> 400
    const badConfirm = await authRoutes.request(
      '/account',
      {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Cookie: 'wellspring_session=del-session',
        },
        body: JSON.stringify({ password: 'my-secret-password', confirmText: 'delete' }),
      },
      h.env
    );
    expect(badConfirm.status).toBe(400);
    expect(h.users.has('u-del')).toBe(true);

    // Wrong password -> 400
    const badPass = await authRoutes.request(
      '/account',
      {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Cookie: 'wellspring_session=del-session',
        },
        body: JSON.stringify({ password: 'wrong-password', confirmText: 'DELETE' }),
      },
      h.env
    );
    expect(badPass.status).toBe(400);
    expect(h.users.has('u-del')).toBe(true);

    // Valid confirmation + password -> 200 and cleans up D1, ANALYTICS_DB, and KV
    const okRes = await authRoutes.request(
      '/account',
      {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Cookie: 'wellspring_session=del-session',
        },
        body: JSON.stringify({ password: 'my-secret-password', confirmText: 'DELETE' }),
      },
      h.env
    );
    expect(okRes.status).toBe(200);
    expect(h.users.has('u-del')).toBe(false);
    expect(h.kvStore.has('profile:deleteme')).toBe(false);

    // Erasure is scoped by the anonymous reader key, and the raw account id is
    // never sent to the analytics database at all.
    expect(h.analyticsDeletes.length).toBeGreaterThan(0);
    const deletedTables = h.analyticsDeletes.map((d) => d.sql);
    expect(deletedTables.some((sql) => sql.includes('telemetry_events'))).toBe(true);
    expect(deletedTables.some((sql) => sql.includes('article_reader_engagement'))).toBe(true);
    for (const del of h.analyticsDeletes) {
      expect(del.sql).toContain('reader_key = ?');
      expect(del.sql).not.toContain('user_id');
      expect(del.args).not.toContain('u-del');
    }
  });

  it('updates last_login_at on login and exposes lastLoginAt in GET /api/admin/users', async () => {
    const h = createAuthHarness();
    await h.seedUser({
      id: 'u-admin',
      email: 'admin@example.com',
      password: 'admin-password',
      isAdmin: true,
      lastLoginAt: 1_700_000_000_000,
    });
    await h.seedUser({
      id: 'u-member',
      email: 'member@example.com',
      password: 'member-password',
      lastLoginAt: null,
    });
    await h.seedSession('admin-tok', 'u-admin');

    const loginRes = await authRoutes.request(
      '/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '203.0.113.30' },
        body: JSON.stringify({ email: 'member@example.com', password: 'member-password' }),
      },
      h.env
    );
    expect(loginRes.status).toBe(200);
    const updatedLoginAt = h.users.get('u-member')?.last_login_at;
    expect(updatedLoginAt).toBeGreaterThan(1_700_000_000_000);

    const adminUsersRes = await adminRoutes.request(
      '/users',
      {
        headers: { Cookie: 'wellspring_session=admin-tok' },
      },
      h.env
    );
    expect(adminUsersRes.status).toBe(200);
    const data = (await adminUsersRes.json()) as {
      users: Array<{ id: string; lastLoginAt: number | null; lastActiveAt: number | null }>;
    };
    const memberRow = data.users.find((u) => u.id === 'u-member');
    expect(memberRow?.lastLoginAt).toBe(updatedLoginAt);
    expect(memberRow?.lastActiveAt).toBeGreaterThan(0);
  });
});
