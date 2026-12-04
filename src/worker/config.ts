import {
  APP_CONFIG_REGISTRY,
  getConfigDefinition,
  parseStoredConfigValue,
  type AppConfigKey,
  type AppConfigValueByKey,
} from '../shared/config';
import { CACHE_KEYS, CACHE_TTLS, kvGetJson, kvPutJson } from './cache';

/**
 * Loads all code-defined config values merged with any OPS_DB overrides,
 * optionally read-through cached in CACHE_KV (config:app).
 */
export async function getAllAppConfig(
  opsDb: D1Database,
  cacheKv?: KVNamespace
): Promise<Record<AppConfigKey, boolean | number | string>> {
  const cached = await kvGetJson<Record<AppConfigKey, boolean | number | string>>(
    cacheKv,
    CACHE_KEYS.appConfig
  );
  if (cached) {
    return cached;
  }

  const { results } = await opsDb
    .prepare('SELECT key, value_json FROM app_config')
    .all<{ key: string; value_json: string }>();

  const stored = new Map<string, string>();
  for (const row of results ?? []) {
    stored.set(row.key, row.value_json);
  }

  const out = {} as Record<AppConfigKey, boolean | number | string>;
  for (const def of APP_CONFIG_REGISTRY) {
    out[def.key] = parseStoredConfigValue(def, stored.get(def.key));
  }

  await kvPutJson(cacheKv, CACHE_KEYS.appConfig, out, CACHE_TTLS.appConfigSeconds);
  return out;
}

/**
 * Reads a single typed config value from OPS_DB (via CACHE_KV when provided),
 * falling back to its code-defined default.
 */
export async function getAppConfig<K extends AppConfigKey>(
  opsDb: D1Database,
  key: K,
  cacheKv?: KVNamespace
): Promise<AppConfigValueByKey<K>> {
  const def = getConfigDefinition(key);
  if (!def) {
    throw new Error(`Unknown app config key: ${key}`);
  }

  if (cacheKv) {
    const all = await getAllAppConfig(opsDb, cacheKv);
    return all[key] as AppConfigValueByKey<K>;
  }

  const row = await opsDb
    .prepare('SELECT value_json FROM app_config WHERE key = ?')
    .bind(key)
    .first<{ value_json: string }>();

  return parseStoredConfigValue(def, row?.value_json) as AppConfigValueByKey<K>;
}
