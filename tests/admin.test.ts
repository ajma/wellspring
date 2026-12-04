import { afterEach, describe, expect, it, vi } from 'vitest';
import { isEmailInAdminAllowlist, sha256Hex } from '../src/worker/auth';
import { computeDiscountedAnnualPrice, MAX_AUDIT_NOTE_LENGTH, normalizeDiscountPercent } from '../src/shared/admin';
import { adminRoutes } from '../src/worker/routes/admin';
import { DEFAULT_PREFERENCES } from '../src/shared/types';
import type { Env } from '../src/worker/env';

interface MockAuditRow {
  id: string;
  actor_user_id: string;
  actor_email: string;
  action: string;
  target_type: string;
  target_id: string | null;
  target_label: string | null;
  summary: string;
  details_json: string;
  created_at: number;
}

interface MockAuditNoteRow {
  id: string;
  audit_log_id: string;
  author_user_id: string;
  author_email: string;
  note: string;
  created_at: number;
}

async function createAdminTestHarness() {
  const rawToken = 'admin-session-token';
  const tokenHash = await sha256Hex(rawToken);
  const secondRawToken = 'second-admin-session-token';
  const secondTokenHash = await sha256Hex(secondRawToken);
  const auditLogs: MockAuditRow[] = [];
  const auditNotes: MockAuditNoteRow[] = [];
  const users = new Map<
    string,
    { id: string; email: string; username: string; is_admin: number; plan: string; plan_status: string; discount_percent: number }
  >([
    [
      'u-target',
      {
        id: 'u-target',
        email: 'user@example.com',
        username: 'RegularUser',
        is_admin: 0,
        plan: 'free',
        plan_status: 'active',
        discount_percent: 0,
      },
    ],
  ]);

  const db = {
    prepare(sql: string) {
      let binds: unknown[] = [];
      const stmt = {
        bind(...args: unknown[]) {
          binds = args;
          return stmt;
        },
        async first() {
          if (sql.includes('FROM sessions s') && sql.includes('JOIN users u')) {
            const incomingHash = String(binds[0]);
            if (incomingHash === secondTokenHash) {
              return {
                session_id: secondTokenHash,
                expires_at: Date.now() + 3600_000,
                id: 'admin-2',
                email: 'ops@example.com',
                username: 'OpsAdmin',
                is_admin: 1,
                plan: 'pro',
                plan_status: 'active',
                plan_expires_at: null,
                preferences_json: JSON.stringify(DEFAULT_PREFERENCES),
                last_active_at: Date.now(),
                created_at: Date.now() - 86_400_000,
              };
            }
            return {
              session_id: tokenHash,
              expires_at: Date.now() + 3600_000,
              id: 'admin-1',
              email: 'admin@example.com',
              username: 'Admin',
              is_admin: 1,
              plan: 'pro',
              plan_status: 'active',
              plan_expires_at: null,
              preferences_json: JSON.stringify(DEFAULT_PREFERENCES),
              last_active_at: Date.now(),
              created_at: Date.now() - 86_400_000,
            };
          }
          if (sql.includes('FROM admin_audit_logs WHERE id = ?')) {
            const found = auditLogs.find((r) => r.id === String(binds[0]));
            return found ? { id: found.id } : null;
          }
          if (sql.includes('FROM users WHERE id = ?')) {
            return users.get(String(binds[0])) ?? null;
          }
          if (sql.includes('FROM feeds f') && sql.includes('WHERE f.id = ?')) {
            return {
              id: 'feed-1',
              url: 'https://example.com/rss.xml',
              title: 'Example Feed',
              etag: '"v1"',
              last_modified: null,
              last_fetched_at: Date.now() - 3600_000,
              consecutive_unchanged: 0,
              consecutive_errors: 0,
              last_article_at: Date.now() - 3600_000,
              max_tier_rank: 2,
              max_subscriber_active_at: Date.now(),
            };
          }
          return null;
        },
        async all() {
          if (sql.includes('FROM admin_audit_notes')) {
            const idSet = new Set(binds.map(String));
            const matching = auditNotes
              .filter((n) => idSet.has(n.audit_log_id))
              .sort((a, b) => a.created_at - b.created_at);
            return { results: matching };
          }
          if (sql.includes('FROM admin_audit_logs')) {
            let filtered = [...auditLogs].sort((a, b) => b.created_at - a.created_at);
            if (sql.includes('target_type = ?')) {
              const tt = String(binds[0]);
              filtered = filtered.filter((r) => r.target_type === tt);
            }
            return { results: filtered };
          }
          return { results: [] };
        },
        async run() {
          if (sql.includes('INSERT INTO admin_audit_notes')) {
            const [id, audit_log_id, author_user_id, author_email, note, created_at] = binds as [
              string,
              string,
              string,
              string,
              string,
              number,
            ];
            auditNotes.push({ id, audit_log_id, author_user_id, author_email, note, created_at });
            return { success: true, meta: { changes: 1 } };
          }
          if (sql.includes('INSERT INTO admin_audit_logs')) {
            const [id, actor_user_id, actor_email, action, target_type, target_id, target_label, summary, details_json, created_at] =
              binds as [string, string, string, string, string, string | null, string | null, string, string, number];
            auditLogs.push({
              id,
              actor_user_id,
              actor_email,
              action,
              target_type,
              target_id,
              target_label,
              summary,
              details_json,
              created_at,
            });
            return { success: true, meta: { changes: 1 } };
          }
          if (sql.includes('UPDATE users SET') && sql.includes('WHERE id = ?')) {
            const targetId = String(binds[binds.length - 1]);
            const u = users.get(targetId);
            if (u) {
              if (sql.includes('discount_percent = ?')) {
                const idx = sql
                  .split('SET ')[1]
                  .split(' WHERE')[0]
                  .split(',')
                  .map((s) => s.trim())
                  .filter((s) => s.includes('?'))
                  .findIndex((s) => s.startsWith('discount_percent'));
                if (idx >= 0) u.discount_percent = Number(binds[idx]);
              }
              if (sql.includes('plan = ?')) {
                u.plan = String(binds[0]);
              }
            }
            return { success: true, meta: { changes: 1 } };
          }
          if (sql.includes('DELETE FROM sessions WHERE user_id = ?')) {
            return { success: true, meta: { changes: 3 } };
          }
          if (sql.includes('DELETE FROM users WHERE id = ?')) {
            users.delete(String(binds[0]));
            return { success: true, meta: { changes: 1 } };
          }
          return { success: true, meta: { changes: 1 } };
        },
      };
      return stmt;
    },
    async batch() {
      return [];
    },
  } as unknown as D1Database;

  const env: Env = {
    DB: db,
    ANALYTICS_DB: db,
    OPS_DB: db,
    CONTENT_BUCKET: undefined as unknown as R2Bucket,
    CACHE_KV: undefined as unknown as KVNamespace,
  };
  const headers = {
    Cookie: `wellspring_session=${rawToken}`,
    'Content-Type': 'application/json',
  };
  const secondAdminHeaders = {
    Cookie: `wellspring_session=${secondRawToken}`,
    'Content-Type': 'application/json',
  };

  return { env, headers, secondAdminHeaders, auditLogs, auditNotes, users };
}

describe('isEmailInAdminAllowlist', () => {
  it('matches case-insensitively across comma-separated allowlists', () => {
    const allowlist = ' a@ajmas.com , Admin@Wellspring.App ';
    expect(isEmailInAdminAllowlist('A@AJMAS.COM', allowlist)).toBe(true);
    expect(isEmailInAdminAllowlist('admin@wellspring.app', allowlist)).toBe(true);
    expect(isEmailInAdminAllowlist('other@example.com', allowlist)).toBe(false);
  });

  it('returns false when allowlist is undefined or empty', () => {
    expect(isEmailInAdminAllowlist('a@ajmas.com', undefined)).toBe(false);
    expect(isEmailInAdminAllowlist('a@ajmas.com', '   ')).toBe(false);
  });
});

describe('user percentage discounts', () => {
  it('normalizes discount percentages cleanly into [0, 100]', () => {
    expect(normalizeDiscountPercent(0)).toBe(0);
    expect(normalizeDiscountPercent(25)).toBe(25);
    expect(normalizeDiscountPercent(100)).toBe(100);
    expect(normalizeDiscountPercent(33.6)).toBe(34);
    expect(normalizeDiscountPercent(-10)).toBe(0);
    expect(normalizeDiscountPercent(150)).toBe(100);
    expect(normalizeDiscountPercent('50')).toBe(50);
    expect(normalizeDiscountPercent(null)).toBe(0);
    expect(normalizeDiscountPercent(undefined)).toBe(0);
    expect(normalizeDiscountPercent(Number.NaN)).toBe(0);
  });

  it('computes effective annual prices after percentage discounts', () => {
    expect(computeDiscountedAnnualPrice('free', 50)).toBe(0);
    expect(computeDiscountedAnnualPrice('plus', 0)).toBe(48);
    expect(computeDiscountedAnnualPrice('plus', 50)).toBe(24);
    expect(computeDiscountedAnnualPrice('plus', 100)).toBe(0);
    expect(computeDiscountedAnnualPrice('pro', 25)).toBe(66.75);
    expect(computeDiscountedAnnualPrice('pro', 100)).toBe(0);
  });

  it('validates and persists discountPercent on PATCH /users/:id', async () => {
    const { env, headers, users, auditLogs } = await createAdminTestHarness();

    const okRes = await adminRoutes.fetch(
      new Request('https://wellspring.test/users/u-target', {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ discountPercent: 40 }),
      }),
      env
    );
    expect(okRes.status).toBe(200);
    expect(users.get('u-target')?.discount_percent).toBe(40);
    expect(auditLogs).toHaveLength(1);
    expect(auditLogs[0].action).toBe('user.discount_updated');

    // Out-of-range discounts rejected with 400 and MUST NOT write audit entries
    for (const bad of [-5, 101, 'fifty']) {
      const badRes = await adminRoutes.fetch(
        new Request('https://wellspring.test/users/u-target', {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ discountPercent: bad }),
        }),
        env
      );
      expect(badRes.status).toBe(400);
    }
    expect(users.get('u-target')?.discount_percent).toBe(40);
    expect(auditLogs).toHaveLength(1);
  });
});

describe('admin audit trail enforcement', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('logs every admin write endpoint and serves filterable results via GET /audit', async () => {
    const { env, headers, auditLogs } = await createAdminTestHarness();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 304 }));

    // 1. Plan update
    expect(
      (
        await adminRoutes.fetch(
          new Request('https://wellspring.test/users/u-target', {
            method: 'PATCH',
            headers,
            body: JSON.stringify({ plan: 'plus' }),
          }),
          env
        )
      ).status
    ).toBe(200);

    // 2. Revoke sessions
    expect(
      (
        await adminRoutes.fetch(
          new Request('https://wellspring.test/users/u-target/revoke-sessions', {
            method: 'POST',
            headers,
          }),
          env
        )
      ).status
    ).toBe(200);

    // 3. Force-refresh feed
    expect(
      (
        await adminRoutes.fetch(
          new Request('https://wellspring.test/feeds/feed-1/refresh', {
            method: 'POST',
            headers,
          }),
          env
        )
      ).status
    ).toBe(200);

    // 4. Run cron maintenance
    expect(
      (
        await adminRoutes.fetch(
          new Request('https://wellspring.test/maintenance/cron', {
            method: 'POST',
            headers,
          }),
          env
        )
      ).status
    ).toBe(200);

    // 5. Prune sessions
    expect(
      (
        await adminRoutes.fetch(
          new Request('https://wellspring.test/maintenance/sessions', {
            method: 'POST',
            headers,
          }),
          env
        )
      ).status
    ).toBe(200);

    // 6. Delete user
    expect(
      (
        await adminRoutes.fetch(
          new Request('https://wellspring.test/users/u-target', {
            method: 'DELETE',
            headers,
          }),
          env
        )
      ).status
    ).toBe(200);

    expect(auditLogs.map((l) => l.action)).toEqual([
      'user.plan_updated',
      'user.sessions_revoked',
      'feed.force_refreshed',
      'maintenance.cron_run',
      'maintenance.sessions_pruned',
      'user.deleted',
    ]);
    expect(auditLogs.every((l) => l.actor_email === 'admin@example.com')).toBe(true);

    // Verify GET /audit returns all entries and supports targetType filtering
    const allAuditRes = await adminRoutes.fetch(
      new Request('https://wellspring.test/audit', { headers }),
      env
    );
    expect(allAuditRes.status).toBe(200);
    const allAudit = (await allAuditRes.json()) as { entries: Array<{ action: string; targetType: string }> };
    expect(allAudit.entries).toHaveLength(6);

    const systemOnlyRes = await adminRoutes.fetch(
      new Request('https://wellspring.test/audit?targetType=system', { headers }),
      env
    );
    const systemOnly = (await systemOnlyRes.json()) as { entries: Array<{ action: string }> };
    expect(systemOnly.entries.map((e) => e.action).sort()).toEqual([
      'maintenance.cron_run',
      'maintenance.sessions_pruned',
    ]);
  });

  it('allows multiple admins to add author-attributed notes to an audit entry and validates input', async () => {
    const { env, headers, secondAdminHeaders, auditLogs, auditNotes } = await createAdminTestHarness();

    // Create an audit entry via discount update
    const patchRes = await adminRoutes.fetch(
      new Request('https://wellspring.test/users/u-target', {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ discountPercent: 50 }),
      }),
      env
    );
    expect(patchRes.status).toBe(200);
    expect(auditLogs).toHaveLength(1);
    const entryId = auditLogs[0].id;

    // Validation: empty/whitespace note rejected
    const emptyRes = await adminRoutes.fetch(
      new Request(`https://wellspring.test/audit/${entryId}/notes`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ note: '   ' }),
      }),
      env
    );
    expect(emptyRes.status).toBe(400);

    // Validation: oversized note rejected
    const longRes = await adminRoutes.fetch(
      new Request(`https://wellspring.test/audit/${entryId}/notes`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ note: 'x'.repeat(MAX_AUDIT_NOTE_LENGTH + 1) }),
      }),
      env
    );
    expect(longRes.status).toBe(400);

    // Validation: non-existent audit entry returns 404
    const missingRes = await adminRoutes.fetch(
      new Request('https://wellspring.test/audit/does-not-exist/notes', {
        method: 'POST',
        headers,
        body: JSON.stringify({ note: 'Hello' }),
      }),
      env
    );
    expect(missingRes.status).toBe(404);

    // Admin 1 adds first note
    const note1Res = await adminRoutes.fetch(
      new Request(`https://wellspring.test/audit/${entryId}/notes`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ note: '  Approved per support ticket #1042  ' }),
      }),
      env
    );
    expect(note1Res.status).toBe(201);
    const note1Body = (await note1Res.json()) as {
      note: { id: string; auditLogId: string; authorUserId: string; authorEmail: string; note: string };
    };
    expect(note1Body.note.auditLogId).toBe(entryId);
    expect(note1Body.note.authorUserId).toBe('admin-1');
    expect(note1Body.note.authorEmail).toBe('admin@example.com');
    expect(note1Body.note.note).toBe('Approved per support ticket #1042');

    // Admin 2 adds second note to the same entry
    const note2Res = await adminRoutes.fetch(
      new Request(`https://wellspring.test/audit/${entryId}/notes`, {
        method: 'POST',
        headers: secondAdminHeaders,
        body: JSON.stringify({ note: 'Confirmed discount applied on billing review.' }),
      }),
      env
    );
    expect(note2Res.status).toBe(201);
    const note2Body = (await note2Res.json()) as {
      note: { authorUserId: string; authorEmail: string; note: string };
    };
    expect(note2Body.note.authorUserId).toBe('admin-2');
    expect(note2Body.note.authorEmail).toBe('ops@example.com');
    expect(auditNotes).toHaveLength(2);

    // GET /audit returns both notes attached to the entry in order
    const listRes = await adminRoutes.fetch(
      new Request('https://wellspring.test/audit', { headers }),
      env
    );
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as {
      entries: Array<{ id: string; notes: Array<{ authorEmail: string; note: string }> }>;
    };
    expect(listBody.entries).toHaveLength(1);
    expect(listBody.entries[0].notes.map((n) => ({ authorEmail: n.authorEmail, note: n.note }))).toEqual([
      { authorEmail: 'admin@example.com', note: 'Approved per support ticket #1042' },
      { authorEmail: 'ops@example.com', note: 'Confirmed discount applied on billing review.' },
    ]);
  });

  it('records justification from PATCH /users/:id directly into audit trail notes and validates it', async () => {
    const { env, headers, users, auditLogs, auditNotes } = await createAdminTestHarness();

    // Blank justification rejected with 400 and does not mutate user or write audit records
    const blankRes = await adminRoutes.fetch(
      new Request('https://wellspring.test/users/u-target', {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ plan: 'pro', discountPercent: 25, justification: '   ' }),
      }),
      env
    );
    expect(blankRes.status).toBe(400);
    expect(users.get('u-target')?.plan).toBe('free');
    expect(users.get('u-target')?.discount_percent).toBe(0);
    expect(auditLogs).toHaveLength(0);
    expect(auditNotes).toHaveLength(0);

    // Valid combined plan + discount + justification succeeds and writes an audit note
    const okRes = await adminRoutes.fetch(
      new Request('https://wellspring.test/users/u-target', {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          plan: 'pro',
          discountPercent: 25,
          justification: '  Long-time beta tester loyalty discount  ',
        }),
      }),
      env
    );
    expect(okRes.status).toBe(200);
    expect(users.get('u-target')?.plan).toBe('pro');
    expect(users.get('u-target')?.discount_percent).toBe(25);
    expect(auditLogs).toHaveLength(1);
    expect(auditNotes).toHaveLength(1);

    const listRes = await adminRoutes.fetch(
      new Request('https://wellspring.test/audit', { headers }),
      env
    );
    const listBody = (await listRes.json()) as {
      entries: Array<{ id: string; notes: Array<{ authorEmail: string; note: string }> }>;
    };
    expect(listBody.entries).toHaveLength(1);
    expect(listBody.entries[0].notes).toEqual([
      expect.objectContaining({
        authorEmail: 'admin@example.com',
        note: 'Long-time beta tester loyalty discount',
      }),
    ]);
  });
});
