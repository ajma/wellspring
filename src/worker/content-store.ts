/**
 * Gzipped R2 storage for heavy article HTML bodies (content_html & full_content_html),
 * fronted by the free Cloudflare Workers Cache API (caches.default) for fast repeat reads.
 */

export interface StoredArticleBody {
  contentHtml: string;
  fullContentHtml: string | null;
}

export interface StoredArticleBodyMeta {
  bytes: number;
  hasContent: boolean;
  hasFullContent: boolean;
}

const EDGE_CACHE_TTL_SECONDS = 86_400; // 24h edge PoP cache (explicitly evicted on write)

export function articleBodyKey(articleId: string): string {
  return `articles/${articleId}.json.gz`;
}

function edgeCacheRequest(articleId: string): Request {
  return new Request(
    `https://cache.wellspring.internal/r2/articles/${encodeURIComponent(articleId)}`,
    { method: 'GET' }
  );
}

function getDefaultEdgeCache(): Cache | null {
  try {
    const maybeCaches = globalThis.caches as (CacheStorage & { default?: Cache }) | undefined;
    return maybeCaches?.default ?? null;
  } catch {
    return null;
  }
}

export async function gzipJson(payload: StoredArticleBody): Promise<Uint8Array> {
  const jsonBytes = new TextEncoder().encode(JSON.stringify(payload));
  if (typeof CompressionStream === 'undefined') {
    return jsonBytes;
  }
  const stream = new Blob([jsonBytes])
    .stream()
    .pipeThrough(new CompressionStream('gzip'));
  const compressed = await new Response(stream).arrayBuffer();
  return new Uint8Array(compressed);
}

export async function gunzipJson(bytes: ArrayBuffer | Uint8Array): Promise<StoredArticleBody | null> {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (view.byteLength === 0) return null;

  let text: string;
  const isGzip = view.byteLength >= 2 && view[0] === 0x1f && view[1] === 0x8b;
  if (isGzip && typeof DecompressionStream !== 'undefined') {
    const copy = new Uint8Array(view.byteLength);
    copy.set(view);
    const stream = new Blob([copy])
      .stream()
      .pipeThrough(new DecompressionStream('gzip'));
    text = await new Response(stream).text();
  } else {
    text = new TextDecoder().decode(view);
  }

  try {
    const parsed = JSON.parse(text) as Partial<StoredArticleBody>;
    return {
      contentHtml: typeof parsed.contentHtml === 'string' ? parsed.contentHtml : '',
      fullContentHtml: typeof parsed.fullContentHtml === 'string' ? parsed.fullContentHtml : null,
    };
  } catch {
    return null;
  }
}

export async function putArticleBody(
  bucket: R2Bucket | undefined,
  articleId: string,
  body: StoredArticleBody
): Promise<StoredArticleBodyMeta> {
  const normalized: StoredArticleBody = {
    contentHtml: body.contentHtml || '',
    fullContentHtml: body.fullContentHtml ?? null,
  };
  const hasContent = normalized.contentHtml.trim().length > 0;
  const hasFullContent = Boolean(normalized.fullContentHtml && normalized.fullContentHtml.trim().length > 0);

  if (!hasContent && !hasFullContent) {
    return { bytes: 0, hasContent: false, hasFullContent: false };
  }

  const compressed = await gzipJson(normalized);
  if (bucket) {
    await bucket.put(articleBodyKey(articleId), compressed, {
      httpMetadata: {
        contentType: 'application/json; charset=utf-8',
        contentEncoding: 'gzip',
      },
    });
  }

  // Evict stale edge cache entry immediately so full-text extractions are strongly consistent
  const edgeCache = getDefaultEdgeCache();
  if (edgeCache) {
    try {
      await edgeCache.delete(edgeCacheRequest(articleId));
    } catch {
      // Ignore cache eviction errors in local/test runtimes
    }
  }

  return {
    bytes: compressed.byteLength,
    hasContent,
    hasFullContent,
  };
}

export async function getArticleBody(
  bucket: R2Bucket | undefined,
  articleId: string
): Promise<StoredArticleBody | null> {
  if (!bucket || !articleId) return null;

  const edgeCache = getDefaultEdgeCache();
  const cacheReq = edgeCacheRequest(articleId);

  if (edgeCache) {
    try {
      const cached = await edgeCache.match(cacheReq);
      if (cached) {
        const parsed = (await cached.json()) as Partial<StoredArticleBody>;
        return {
          contentHtml: typeof parsed.contentHtml === 'string' ? parsed.contentHtml : '',
          fullContentHtml: typeof parsed.fullContentHtml === 'string' ? parsed.fullContentHtml : null,
        };
      }
    } catch {
      // Fall through to R2 on cache error
    }
  }

  const obj = await bucket.get(articleBodyKey(articleId));
  if (!obj) return null;

  const buf = await obj.arrayBuffer();
  const decoded = await gunzipJson(buf);
  if (!decoded) return null;

  if (edgeCache) {
    try {
      await edgeCache.put(
        cacheReq,
        new Response(JSON.stringify(decoded), {
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': `public, max-age=${EDGE_CACHE_TTL_SECONDS}`,
          },
        })
      );
    } catch {
      // Non-fatal
    }
  }

  return decoded;
}

export async function getArticleBodiesBatch(
  bucket: R2Bucket | undefined,
  articleIds: readonly string[],
  concurrency = 12
): Promise<Map<string, StoredArticleBody>> {
  const result = new Map<string, StoredArticleBody>();
  if (!bucket || articleIds.length === 0) return result;

  const uniqueIds = Array.from(new Set(articleIds.filter(Boolean)));
  const limit = Math.max(1, Math.min(concurrency, uniqueIds.length));

  let cursor = 0;
  const worker = async () => {
    while (cursor < uniqueIds.length) {
      const id = uniqueIds[cursor++];
      try {
        const body = await getArticleBody(bucket, id);
        if (body) result.set(id, body);
      } catch {
        // Keep partial batch resilient if a single R2 read fails
      }
    }
  };

  await Promise.all(Array.from({ length: limit }, () => worker()));
  return result;
}

export async function mergeAndPutFullContent(
  bucket: R2Bucket | undefined,
  articleId: string,
  fullContentHtml: string
): Promise<StoredArticleBodyMeta> {
  const existing = await getArticleBody(bucket, articleId);
  return putArticleBody(bucket, articleId, {
    contentHtml: existing?.contentHtml ?? '',
    fullContentHtml,
  });
}
