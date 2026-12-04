import { describe, expect, it } from 'vitest';
import {
  APP_CONFIG_REGISTRY,
  getConfigDefinition,
  parseStoredConfigValue,
  validateConfigValue,
} from '../src/shared/config';
import { DEFAULT_PREFERENCES } from '../src/shared/types';
import { sha256Hex } from '../src/worker/auth';
import { getAppConfig } from '../src/worker/config';
import { adminRoutes } from '../src/worker/routes/admin';
import type { Env } from '../src/worker/env';

async function createConfigTestHarness() {
  const rawToken = 'admin-config-token';
  const tokenHash = await sha256Hex(rawToken);
  const store = new Map<
    string,
    { key: string; value_json: string; updated_by_user_id: string | null; updated_by_email: string | null; updated_at: number }
  >();
  const auditLogs: Array<{ action: string; target_type: string; target_id: string | null; summary: string }> = [];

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
          if (sql.includes('FROM app_config WHERE key = ?')) {
            return store.get(String(binds[0])) ?? null;
          }
          return null;
        },
        async all() {
          if (sql.includes('FROM app_config')) {
            return { results: Array.from(store.values()) };
          }
          return { results: [] };
        },
        async run() {
          if (sql.includes('INSERT INTO app_config')) {
            const [key, value_json, updated_by_user_id, updated_by_email, updated_at] = binds as [
              string,
              string,
              string | null,
              string | null,
              number,
            ];
            store.set(key, { key, value_json, updated_by_user_id, updated_by_email, updated_at });
            return { success: true, meta: { changes: 1 } };
          }
          if (sql.includes('DELETE FROM app_config WHERE key = ?')) {
            store.delete(String(binds[0]));
            return { success: true, meta: { changes: 1 } };
          }
          if (sql.includes('INSERT INTO admin_audit_logs')) {
            const [, , , action, target_type, target_id, , summary] = binds as [
              string,
              string,
              string,
              string,
              string,
              string | null,
              string | null,
              string,
            ];
            auditLogs.push({ action, target_type, target_id, summary });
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

  return { env, db, headers, store, auditLogs };
}

describe('app config validation & parsing', () => {
  it('validates boolean, integer, float, and string definitions strictly', () => {
    const boolDef = getConfigDefinition('features.ai_enabled')!;
    expect(validateConfigValue(boolDef, true)).toEqual({ ok: true, value: true });
    expect(validateConfigValue(boolDef, 'true').ok).toBe(false);

    const intDef = getConfigDefinition('feeds.cron_batch_size')!;
    expect(validateConfigValue(intDef, 50)).toEqual({ ok: true, value: 50 });
    expect(validateConfigValue(intDef, 12.5).ok).toBe(false);
    expect(validateConfigValue(intDef, 0).ok).toBe(false);
    expect(validateConfigValue(intDef, 999).ok).toBe(false);

    const floatDef = getConfigDefinition('ai.temperature')!;
    expect(validateConfigValue(floatDef, 0.75)).toEqual({ ok: true, value: 0.75 });
    expect(validateConfigValue(floatDef, -0.1).ok).toBe(false);
    expect(validateConfigValue(floatDef, 2.5).ok).toBe(false);
    expect(validateConfigValue(floatDef, '0.5').ok).toBe(false);

    const strDef = getConfigDefinition('general.announcement_banner')!;
    expect(validateConfigValue(strDef, 'Maintenance tonight')).toEqual({
      ok: true,
      value: 'Maintenance tonight',
    });
    expect(validateConfigValue(strDef, 123).ok).toBe(false);
    expect(validateConfigValue(strDef, 'x'.repeat(301)).ok).toBe(false);
  });

  it('falls back to defaultValue when stored JSON is missing or corrupted', () => {
    const intDef = getConfigDefinition('feeds.cron_batch_size')!;
    expect(parseStoredConfigValue(intDef, null)).toBe(intDef.defaultValue);
    expect(parseStoredConfigValue(intDef, '{bad-json')).toBe(intDef.defaultValue);
    expect(parseStoredConfigValue(intDef, '"not-a-number"')).toBe(intDef.defaultValue);
    expect(parseStoredConfigValue(intDef, '40')).toBe(40);
  });
});

describe('admin config API & audit logging', () => {
  it('serves all code-defined keys, updates all 4 types, validates errors, resets, and writes audit logs', async () => {
    const { env, db, headers, auditLogs } = await createConfigTestHarness();

    // Initial GET returns every code-defined key with default values
    const getRes = await adminRoutes.fetch(new Request('https://wellspring.test/config', { headers }), env);
    expect(getRes.status).toBe(200);
    const getBody = (await getRes.json()) as { items: Array<{ key: string; isOverridden: boolean }> };
    expect(getBody.items).toHaveLength(APP_CONFIG_REGISTRY.length);
    expect(getBody.items.every((i) => !i.isOverridden)).toBe(true);

    // Unknown key rejected with 404
    const unknownRes = await adminRoutes.fetch(
      new Request('https://wellspring.test/config/does.not.exist', {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ value: true }),
      }),
      env
    );
    expect(unknownRes.status).toBe(404);

    // Invalid type rejected with 400 (float passed to integer key)
    const badTypeRes = await adminRoutes.fetch(
      new Request('https://wellspring.test/config/feeds.cron_batch_size', {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ value: 12.5 }),
      }),
      env
    );
    expect(badTypeRes.status).toBe(400);
    expect(auditLogs).toHaveLength(0);

    // Update boolean, integer, float, and string keys
    const updates: Array<[string, boolean | number | string]> = [
      ['features.ai_enabled', true],
      ['feeds.cron_batch_size', 60],
      ['ai.temperature', 0.85],
      ['general.announcement_banner', 'Welcome to Wellspring!'],
    ];

    for (const [key, value] of updates) {
      const res = await adminRoutes.fetch(
        new Request(`https://wellspring.test/config/${encodeURIComponent(key)}`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ value }),
        }),
        env
      );
      expect(res.status).toBe(200);
      const body = (await res.json()) as { item: { value: unknown; isOverridden: boolean; updatedByEmail: string } };
      expect(body.item.value).toBe(value);
      expect(body.item.isOverridden).toBe(true);
      expect(body.item.updatedByEmail).toBe('admin@example.com');
    }

    // Typed runtime helper reads overridden values directly
    expect(await getAppConfig(db, 'features.ai_enabled')).toBe(true);
    expect(await getAppConfig(db, 'feeds.cron_batch_size')).toBe(60);
    expect(await getAppConfig(db, 'ai.temperature')).toBe(0.85);
    expect(await getAppConfig(db, 'general.announcement_banner')).toBe('Welcome to Wellspring!');

    // Resetting removes override and restores default
    const resetRes = await adminRoutes.fetch(
      new Request('https://wellspring.test/config/ai.temperature', {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ reset: true }),
      }),
      env
    );
    expect(resetRes.status).toBe(200);
    const resetBody = (await resetRes.json()) as { item: { value: number; isOverridden: boolean } };
    expect(resetBody.item.value).toBe(0.3);
    expect(resetBody.item.isOverridden).toBe(false);
    expect(await getAppConfig(db, 'ai.temperature')).toBe(0.3);

    // All 4 updates + 1 reset logged to admin_audit_logs
    expect(auditLogs.map((l) => l.action)).toEqual([
      'config.updated',
      'config.updated',
      'config.updated',
      'config.updated',
      'config.reset',
    ]);
    expect(auditLogs.every((l) => l.target_type === 'config')).toBe(true);
  });
});
