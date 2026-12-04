export type AppConfigValueType = 'boolean' | 'integer' | 'float' | 'string';

export type AppConfigCategory = 'Features' | 'Fetching' | 'AI' | 'General';

export interface AppConfigDefinition<T = boolean | number | string> {
  key: string;
  type: AppConfigValueType;
  label: string;
  description: string;
  category: AppConfigCategory;
  defaultValue: T;
  min?: number;
  max?: number;
  maxLength?: number;
}

/**
 * Code-defined runtime configuration registry.
 * Add new feature flags, numeric limits, floats, or string settings here —
 * overrides are persisted in D1 (`app_config`) and managed via `/admin/config`.
 */
export const APP_CONFIG_REGISTRY = [
  {
    key: 'features.ai_enabled',
    type: 'boolean',
    label: 'Enable AI Features',
    description: 'Master toggle for Cloudflare Workers AI features such as article summaries and auto-tagging.',
    category: 'AI',
    defaultValue: false,
  },
  {
    key: 'ai.default_model',
    type: 'string',
    label: 'Default AI Model',
    description: 'Cloudflare Workers AI model identifier used for summarization and content analysis.',
    category: 'AI',
    defaultValue: '@cf/meta/llama-3.1-8b-instruct',
    maxLength: 160,
  },
  {
    key: 'ai.temperature',
    type: 'float',
    label: 'AI Sampling Temperature',
    description: 'Controls randomness of AI outputs (0.0 = deterministic, 1.0 = more creative).',
    category: 'AI',
    defaultValue: 0.3,
    min: 0,
    max: 2,
  },
  {
    key: 'features.public_signups_enabled',
    type: 'boolean',
    label: 'Allow Public Signups',
    description: 'When disabled, new account registration is blocked while existing users can still sign in.',
    category: 'Features',
    defaultValue: true,
  },
  {
    key: 'feeds.cron_batch_size',
    type: 'integer',
    label: 'Cron Feed Refresh Batch Size',
    description: 'Maximum number of due feeds fetched per 5-minute scheduled cron run.',
    category: 'Fetching',
    defaultValue: 25,
    min: 1,
    max: 200,
  },
  {
    key: 'feeds.backoff_multiplier',
    type: 'float',
    label: 'Adaptive Backoff Multiplier',
    description: 'Multiplier applied to polling intervals when a feed repeatedly returns no new articles.',
    category: 'Fetching',
    defaultValue: 1.5,
    min: 1,
    max: 5,
  },
  {
    key: 'general.announcement_banner',
    type: 'string',
    label: 'Site Announcement Banner',
    description: 'Optional short notice text displayed to signed-in users. Leave empty to hide.',
    category: 'General',
    defaultValue: '',
    maxLength: 300,
  },
] as const satisfies readonly AppConfigDefinition[];

export type AppConfigEntryDef = (typeof APP_CONFIG_REGISTRY)[number];
export type AppConfigKey = AppConfigEntryDef['key'];

export type AppConfigValueByKey<K extends AppConfigKey> = Extract<
  AppConfigEntryDef,
  { key: K }
>['defaultValue'];

export interface AdminConfigItem {
  key: string;
  type: AppConfigValueType;
  label: string;
  description: string;
  category: AppConfigCategory;
  defaultValue: boolean | number | string;
  value: boolean | number | string;
  isOverridden: boolean;
  min?: number;
  max?: number;
  maxLength?: number;
  updatedAt: number | null;
  updatedByEmail: string | null;
}

const REGISTRY_MAP = new Map<string, AppConfigDefinition>(
  APP_CONFIG_REGISTRY.map((def) => [def.key, def])
);

export function getConfigDefinition(key: string): AppConfigDefinition | undefined {
  return REGISTRY_MAP.get(key);
}

export function validateConfigValue(
  def: AppConfigDefinition,
  raw: unknown
): { ok: true; value: boolean | number | string } | { ok: false; error: string } {
  switch (def.type) {
    case 'boolean': {
      if (typeof raw !== 'boolean') {
        return { ok: false, error: `${def.key} must be a boolean (true or false).` };
      }
      return { ok: true, value: raw };
    }
    case 'integer': {
      if (typeof raw !== 'number' || !Number.isFinite(raw) || !Number.isInteger(raw)) {
        return { ok: false, error: `${def.key} must be an integer.` };
      }
      if (def.min !== undefined && raw < def.min) {
        return { ok: false, error: `${def.key} must be at least ${def.min}.` };
      }
      if (def.max !== undefined && raw > def.max) {
        return { ok: false, error: `${def.key} must be at most ${def.max}.` };
      }
      return { ok: true, value: raw };
    }
    case 'float': {
      if (typeof raw !== 'number' || !Number.isFinite(raw)) {
        return { ok: false, error: `${def.key} must be a valid number.` };
      }
      if (def.min !== undefined && raw < def.min) {
        return { ok: false, error: `${def.key} must be at least ${def.min}.` };
      }
      if (def.max !== undefined && raw > def.max) {
        return { ok: false, error: `${def.key} must be at most ${def.max}.` };
      }
      return { ok: true, value: raw };
    }
    case 'string': {
      if (typeof raw !== 'string') {
        return { ok: false, error: `${def.key} must be a string.` };
      }
      if (def.maxLength !== undefined && raw.length > def.maxLength) {
        return {
          ok: false,
          error: `${def.key} must be ${def.maxLength} characters or fewer.`,
        };
      }
      return { ok: true, value: raw };
    }
  }
}

export function parseStoredConfigValue(
  def: AppConfigDefinition,
  rawJson: string | null | undefined
): boolean | number | string {
  if (rawJson === null || rawJson === undefined) return def.defaultValue;
  try {
    const parsed = JSON.parse(rawJson);
    const validated = validateConfigValue(def, parsed);
    return validated.ok ? validated.value : def.defaultValue;
  } catch {
    return def.defaultValue;
  }
}
