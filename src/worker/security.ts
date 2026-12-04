import type { Context } from 'hono';
import type { AppContext, Env, RateLimitBinding } from './env';

export interface TurnstileVerifyResult {
  ok: boolean;
  skipped?: boolean;
  reason?: string;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

const TURNSTILE_SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const TURNSTILE_TIMEOUT_MS = 10_000;

/**
 * Extracts the best-available client IP address from Cloudflare / proxy headers.
 */
export function getClientIp(c: Context<AppContext>): string {
  const cfIp = c.req.header('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp;
  const xff = c.req.header('x-forwarded-for')?.split(',')[0]?.trim();
  if (xff) return xff;
  return '127.0.0.1';
}

/**
 * Canonical Cloudflare Turnstile server-side verification.
 * - When `TURNSTILE_SECRET` is unset (e.g. local dev before widget provisioning),
 *   returns `{ ok: true, skipped: true }`.
 * - When `TURNSTILE_SECRET` IS set, fails closed on missing/oversized tokens,
 *   network/HTTP/JSON errors, `success !== true`, action mismatch, or hostname
 *   mismatch (when `TURNSTILE_HOSTNAMES` is configured).
 */
export async function verifyTurnstileToken(
  env: Pick<Env, 'TURNSTILE_SECRET' | 'TURNSTILE_HOSTNAMES'>,
  options: {
    token: unknown;
    expectedAction: string;
    remoteIp?: string;
    fetchImpl?: typeof fetch;
  }
): Promise<TurnstileVerifyResult> {
  const secret = (env.TURNSTILE_SECRET || '').trim();
  if (!secret) {
    return { ok: true, skipped: true };
  }

  const token = options.token;
  if (typeof token !== 'string' || token.length === 0 || token.length > 2048) {
    return { ok: false, reason: 'missing_token' };
  }

  const expectedHostnames = new Set(
    (env.TURNSTILE_HOSTNAMES || '')
      .split(',')
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean)
  );

  const form = new URLSearchParams({
    secret,
    response: token,
  });
  if (options.remoteIp) {
    form.set('remoteip', options.remoteIp);
  }

  const fetchFn = options.fetchImpl ?? fetch;
  let result: {
    success?: boolean;
    action?: string;
    hostname?: string;
    'error-codes'?: string[];
  };

  try {
    const res = await fetchFn(TURNSTILE_SITEVERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      signal: AbortSignal.timeout(TURNSTILE_TIMEOUT_MS),
      body: form,
    });
    if (!res.ok) {
      return { ok: false, reason: `siteverify_http_${res.status}` };
    }
    result = (await res.json()) as typeof result;
  } catch {
    return { ok: false, reason: 'siteverify_error' };
  }

  if (result.success !== true) {
    return { ok: false, reason: 'verification_failed' };
  }
  if (options.expectedAction && result.action !== options.expectedAction) {
    return { ok: false, reason: 'action_mismatch' };
  }
  if (expectedHostnames.size > 0) {
    const hostname = (result.hostname || '').trim().toLowerCase();
    if (!hostname || !expectedHostnames.has(hostname)) {
      return { ok: false, reason: 'hostname_mismatch' };
    }
  }

  return { ok: true };
}

// Per-isolate fallback counter for local dev / unit tests when no RateLimitBinding or KV is present
const memoryRateBuckets = new Map<string, { count: number; resetAt: number }>();

export function resetMemoryRateLimits(): void {
  memoryRateBuckets.clear();
}

/**
 * Enforces a fixed-window rate limit using:
 * 1) Native Cloudflare Workers Rate Limiting binding (`binding`) when configured,
 * 2) KV fixed-window counter (`kv`) for cross-isolate enforcement, or
 * 3) Per-isolate in-memory fallback when neither is bound.
 */
export async function enforceRateLimit(options: {
  scope: string;
  key: string;
  maxRequests: number;
  windowSec: number;
  binding?: RateLimitBinding;
  kv?: KVNamespace;
  now?: number;
}): Promise<RateLimitResult> {
  const now = options.now ?? Date.now();
  const windowMs = options.windowSec * 1000;
  const bucketId = Math.floor(now / windowMs);
  const resetAt = (bucketId + 1) * windowMs;
  const retryAfterSec = Math.max(1, Math.ceil((resetAt - now) / 1000));

  if (options.binding && typeof options.binding.limit === 'function') {
    try {
      const outcome = await options.binding.limit({ key: `${options.scope}:${options.key}` });
      return {
        allowed: outcome.success,
        remaining: outcome.success ? Math.max(0, options.maxRequests - 1) : 0,
        retryAfterSec,
      };
    } catch {
      // Fall through to KV / memory counter if binding throws
    }
  }

  const bucketKey = `rl:${options.scope}:${options.key}:${bucketId}`;

  if (options.kv) {
    try {
      const raw = await options.kv.get(bucketKey);
      const current = raw ? Number(raw) : 0;
      if (Number.isFinite(current) && current >= options.maxRequests) {
        return { allowed: false, remaining: 0, retryAfterSec };
      }
      const next = (Number.isFinite(current) ? current : 0) + 1;
      await options.kv.put(bucketKey, String(next), {
        expirationTtl: Math.max(60, options.windowSec + 10),
      });
      return {
        allowed: true,
        remaining: Math.max(0, options.maxRequests - next),
        retryAfterSec,
      };
    } catch {
      // Fall through to in-memory counter
    }
  }

  // Prune expired buckets opportunistically so the map stays small
  if (memoryRateBuckets.size > 500) {
    for (const [k, entry] of memoryRateBuckets) {
      if (entry.resetAt <= now) memoryRateBuckets.delete(k);
    }
  }

  const existing = memoryRateBuckets.get(bucketKey);
  const current = existing && existing.resetAt > now ? existing.count : 0;
  if (current >= options.maxRequests) {
    return { allowed: false, remaining: 0, retryAfterSec };
  }

  const next = current + 1;
  memoryRateBuckets.set(bucketKey, { count: next, resetAt });
  return {
    allowed: true,
    remaining: Math.max(0, options.maxRequests - next),
    retryAfterSec,
  };
}
