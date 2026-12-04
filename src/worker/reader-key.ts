/**
 * Reader-key anonymization for engagement analytics.
 *
 * Wellspring never stores a durable link between a user account and what that
 * account read. Instead, engagement rollups are keyed by a `reader_key`:
 *
 *     reader_key = HMAC-SHA256(period_salt, user_id)
 *
 * The salt is random per period, lives only in CACHE_KV, and is never archived.
 * Once a period's salt expires, the rows written under it become permanently
 * unlinkable to any account — while still supporting exact distinct-reader
 * counts within a period, which is all Popular Articles and Suggested Sites need.
 *
 * Period length is one week, chosen to match the 24h / 7d / 30d popularity
 * windows: distinct-reader counts are exact for 24h and 7d, and may count a
 * returning reader once per week across the 30d window.
 */

export const READER_PERIOD_MS = 7 * 24 * 60 * 60 * 1000; // 1 week
const SALT_BYTES = 32;
const PRESEED_LEAD_MS = 24 * 60 * 60 * 1000; // Pre-seed next week's salt 24h early so KV converges
/** Salt outlives its own period plus a 1-week grace (and pre-seed lead) for erasure & clock skew. */
const SALT_TTL_SECONDS = Math.round((READER_PERIOD_MS * 2 + PRESEED_LEAD_MS) / 1000);

/** Stable identifier for the period containing `now` (e.g. `w2918`). */
export function getReaderPeriod(now = Date.now()): string {
  return `w${Math.floor(now / READER_PERIOD_MS)}`;
}

/** The period immediately before `period`, used for best-effort erasure on account deletion. */
export function getPreviousReaderPeriod(period: string): string {
  const n = Number(period.replace(/^w/, ''));
  if (!Number.isFinite(n)) return period;
  return `w${n - 1}`;
}

/** The period immediately after `period`, used to pre-seed salts before weekly rollover. */
export function getNextReaderPeriod(period: string): string {
  const n = Number(period.replace(/^w/, ''));
  if (!Number.isFinite(n)) return period;
  return `w${n + 1}`;
}

export function readerSaltCacheKey(period: string): string {
  return `telemetry:readersalt:${period}`;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Returns the salt for `period`, creating and storing a random one if absent.
 * Returns null when KV is unavailable so callers can skip identified rollups
 * entirely rather than fall back to storing a raw user id.
 */
export async function getOrCreateReaderSalt(
  kv: KVNamespace | undefined,
  period: string
): Promise<string | null> {
  if (!kv) return null;
  const key = readerSaltCacheKey(period);
  try {
    const existing = await kv.get(key, 'text');
    if (existing) return existing;
    const fresh = toHex(crypto.getRandomValues(new Uint8Array(SALT_BYTES)));
    await kv.put(key, fresh, { expirationTtl: SALT_TTL_SECONDS });
    return fresh;
  } catch {
    return null;
  }
}

/** Reads an existing salt without creating one. Used for erasure, never for writes. */
export async function getExistingReaderSalt(
  kv: KVNamespace | undefined,
  period: string
): Promise<string | null> {
  if (!kv) return null;
  try {
    return (await kv.get(readerSaltCacheKey(period), 'text')) ?? null;
  } catch {
    return null;
  }
}

/** Derives the opaque, period-scoped reader key for a user. */
export async function deriveReaderKey(userId: string, salt: string): Promise<string> {
  const enc = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(salt),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', cryptoKey, enc.encode(userId));
  return toHex(new Uint8Array(sig)).slice(0, 32);
}

/** Resolves the current period's reader key, or null when no salt is obtainable. */
export async function resolveCurrentReaderKey(
  kv: KVNamespace | undefined,
  userId: string,
  now = Date.now()
): Promise<{ period: string; readerKey: string } | null> {
  const period = getReaderPeriod(now);
  const salt = await getOrCreateReaderSalt(kv, period);
  if (!salt) return null;
  return { period, readerKey: await deriveReaderKey(userId, salt) };
}

/**
 * Called from cron to pre-seed next week's salt within 24h of the period boundary.
 * Because cron runs from a single invocation rather than concurrently across PoPs,
 * this prevents a KV put-race at weekly rollover so all PoPs observe one converged salt.
 */
export async function preseedNextReaderSalt(
  kv: KVNamespace | undefined,
  now = Date.now()
): Promise<boolean> {
  if (!kv) return false;
  const elapsedInPeriod = ((now % READER_PERIOD_MS) + READER_PERIOD_MS) % READER_PERIOD_MS;
  const remainingMs = READER_PERIOD_MS - elapsedInPeriod;
  if (remainingMs > PRESEED_LEAD_MS) return false;
  const nextPeriod = getNextReaderPeriod(getReaderPeriod(now));
  const salt = await getOrCreateReaderSalt(kv, nextPeriod);
  return salt !== null;
}

/**
 * Best-effort erasure of a user's still-linkable analytics rows on account deletion.
 *
 * Only periods whose salt is still in KV can be resolved back to a reader key;
 * rows from expired periods are already anonymous and are intentionally left in
 * place as aggregate counts. Returns the periods that were purged.
 */
export async function purgeReaderAnalytics(
  analyticsDb: D1Database | undefined,
  kv: KVNamespace | undefined,
  userId: string,
  now = Date.now()
): Promise<string[]> {
  if (!analyticsDb) return [];
  const current = getReaderPeriod(now);
  const periods = [current, getPreviousReaderPeriod(current)];
  const purged: string[] = [];

  for (const period of periods) {
    const salt = await getExistingReaderSalt(kv, period);
    if (!salt) continue;
    const readerKey = await deriveReaderKey(userId, salt);
    try {
      await analyticsDb.batch([
        analyticsDb
          .prepare('DELETE FROM telemetry_events WHERE period = ? AND reader_key = ?')
          .bind(period, readerKey),
        analyticsDb
          .prepare('DELETE FROM article_reader_engagement WHERE period = ? AND reader_key = ?')
          .bind(period, readerKey),
      ]);
      purged.push(period);
    } catch {
      // Non-fatal if analytics tables are unavailable
    }
  }
  return purged;
}
