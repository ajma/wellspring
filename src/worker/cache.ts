/**
 * Fault-tolerant Cloudflare KV cache helpers (CACHE_KV) for low-write, high-read data:
 * favicons, runtime app_config, Dashboard Popular Articles / Suggested Sites, and Public Profiles.
 */

export const CACHE_KEYS = {
  appConfig: 'config:app',
  favicon: (feedId: string) => `favicon:${feedId}`,
  popularArticles: (days: number, limit: number) => `popular:articles:${days}:${limit}`,
  suggestedSites: (limit: number) => `suggested:sites:${limit}`,
  publicProfile: (handle: string) => `profile:${handle.toLowerCase()}`,
} as const;

export const CACHE_TTLS = {
  faviconSeconds: 60 * 60 * 24 * 30, // 30 days
  appConfigSeconds: 60 * 60 * 24, // 24 hours (explicitly invalidated on /admin/config writes)
  popularArticlesSeconds: 60 * 10, // 10 minutes
  suggestedSitesSeconds: 60 * 10, // 10 minutes
  publicProfileSeconds: 60 * 5, // 5 minutes (invalidated on profile update)
} as const;

export interface CachedFavicon {
  bytes: ArrayBuffer;
  contentType: string;
}

export async function kvGetJson<T>(
  kv: KVNamespace | undefined,
  key: string
): Promise<T | null> {
  if (!kv) return null;
  try {
    const raw = await kv.get(key, 'text');
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function kvPutJson(
  kv: KVNamespace | undefined,
  key: string,
  value: unknown,
  ttlSeconds: number
): Promise<void> {
  if (!kv) return;
  try {
    await kv.put(key, JSON.stringify(value), {
      expirationTtl: Math.max(60, Math.round(ttlSeconds)),
    });
  } catch {
    // Cache writes are always best-effort
  }
}

export async function kvDelete(kv: KVNamespace | undefined, key: string): Promise<void> {
  if (!kv) return;
  try {
    await kv.delete(key);
  } catch {
    // Best-effort
  }
}

export async function kvGetFavicon(
  kv: KVNamespace | undefined,
  feedId: string
): Promise<CachedFavicon | null> {
  if (!kv) return null;
  try {
    const { value, metadata } = await kv.getWithMetadata<{ contentType?: string }>(
      CACHE_KEYS.favicon(feedId),
      'arrayBuffer'
    );
    if (!value || value.byteLength === 0 || !metadata?.contentType) {
      return null;
    }
    return {
      bytes: value,
      contentType: metadata.contentType,
    };
  } catch {
    return null;
  }
}

export async function kvPutFavicon(
  kv: KVNamespace | undefined,
  feedId: string,
  bytes: ArrayBuffer,
  contentType: string,
  ttlSeconds = CACHE_TTLS.faviconSeconds
): Promise<void> {
  if (!kv || bytes.byteLength === 0) return;
  try {
    await kv.put(CACHE_KEYS.favicon(feedId), bytes, {
      expirationTtl: Math.max(60, Math.round(ttlSeconds)),
      metadata: { contentType },
    });
  } catch {
    // Best-effort
  }
}
