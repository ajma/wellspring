import { Hono } from 'hono';
import type { AppContext } from '../env';
import { kvGetFavicon, kvPutFavicon } from '../cache';
import { assertSafeFeedUrl } from '../feeds-service';

export const MAX_FAVICON_BYTES = 256 * 1024; // 256 KB cap for favicons
const FETCH_TIMEOUT_MS = 4000;

/**
 * Tiny clean monochrome RSS icon returned with HTTP 200 whenever a remote
 * favicon is missing, 404, blocked by CORP, or invalid. Prevents browser
 * console/network errors while keeping responses cacheable and cookie-free.
 */
export const FALLBACK_FAVICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#64748b" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11a9 9 0 0 1 9 9"/><path d="M4 4a16 16 0 0 1 16 16"/><circle cx="5" cy="19" r="1.5" fill="#64748b"/></svg>';

/**
 * Rewrites external feed icon URLs to our cookie-free first-party proxy so
 * browsers never send/receive third-party tracking cookies, hit CORP blocks,
 * or log 404 console errors for dead third-party favicons.
 */
export function proxyFeedIconUrl(feedId: string, rawIconUrl: string | null): string | null {
  if (!rawIconUrl) return null;
  if (rawIconUrl.startsWith('/') || rawIconUrl.startsWith('data:')) {
    return rawIconUrl;
  }
  return `/api/favicon/${encodeURIComponent(feedId)}`;
}

/**
 * Validates and normalizes an upstream favicon Content-Type header.
 * Returns null if the response is not an image (e.g. HTML error page).
 */
export function resolveSafeImageContentType(
  rawContentType: string | null,
  url: string
): string | null {
  const mime = (rawContentType || '').split(';')[0].trim().toLowerCase();
  if (mime.startsWith('image/')) {
    return mime;
  }
  if (
    (mime === '' || mime === 'application/octet-stream' || mime === 'binary/octet-stream') &&
    /\.ico(?:$|\?)/i.test(url)
  ) {
    return 'image/x-icon';
  }
  return null;
}

function fallbackIconResponse(): Response {
  return new Response(FALLBACK_FAVICON_SVG, {
    status: 200,
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Content-Security-Policy': 'sandbox',
    },
  });
}

export const faviconRoutes = new Hono<AppContext>();

faviconRoutes.get('/:feedId', async (c) => {
  const feedId = c.req.param('feedId');
  if (!feedId || feedId.length > 128) {
    return fallbackIconResponse();
  }

  // Fast path: serve cached favicon directly from CACHE_KV without touching D1 or upstream origin
  const cachedFavicon = await kvGetFavicon(c.env.CACHE_KV, feedId);
  if (cachedFavicon) {
    return new Response(cachedFavicon.bytes, {
      status: 200,
      headers: {
        'Content-Type': cachedFavicon.contentType,
        'Cache-Control': 'public, max-age=604800, stale-while-revalidate=86400',
        'X-Content-Type-Options': 'nosniff',
        'Cross-Origin-Resource-Policy': 'same-origin',
        'Content-Security-Policy': 'sandbox',
      },
    });
  }

  const row = await c.env.DB.prepare('SELECT icon_url FROM feeds WHERE id = ?')
    .bind(feedId)
    .first<{ icon_url: string | null }>();

  if (!row?.icon_url) {
    return fallbackIconResponse();
  }

  let safeUrl: string;
  try {
    safeUrl = assertSafeFeedUrl(row.icon_url, false);
  } catch {
    return fallbackIconResponse();
  }

  try {
    const res = await fetch(safeUrl, {
      redirect: 'follow',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        Accept: 'image/avif,image/webp,image/png,image/svg+xml,image/x-icon,image/*;q=0.8',
        'User-Agent': 'WellspringReader/1.0 (+https://wellspring.app)',
      },
    });

    if (!res.ok) {
      return fallbackIconResponse();
    }

    // Re-validate post-redirect URL against SSRF rules
    const finalUrl = res.url || safeUrl;
    assertSafeFeedUrl(finalUrl, false);

    const contentType = resolveSafeImageContentType(res.headers.get('content-type'), finalUrl);
    if (!contentType) {
      return fallbackIconResponse();
    }

    const declaredLength = Number(res.headers.get('content-length') || '0');
    if (declaredLength > MAX_FAVICON_BYTES) {
      return fallbackIconResponse();
    }

    const bytes = await res.arrayBuffer();
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_FAVICON_BYTES) {
      return fallbackIconResponse();
    }

    await kvPutFavicon(c.env.CACHE_KV, feedId, bytes, contentType);

    return new Response(bytes, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=604800, stale-while-revalidate=86400',
        'X-Content-Type-Options': 'nosniff',
        'Cross-Origin-Resource-Policy': 'same-origin',
        'Content-Security-Policy': 'sandbox',
      },
    });
  } catch {
    return fallbackIconResponse();
  }
});
