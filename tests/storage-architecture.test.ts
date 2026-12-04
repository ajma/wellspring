import { describe, expect, it } from 'vitest';
import {
  articleBodyKey,
  getArticleBodiesBatch,
  getArticleBody,
  gunzipJson,
  gzipJson,
  mergeAndPutFullContent,
  putArticleBody,
} from '../src/worker/content-store';
import {
  CACHE_KEYS,
  kvDelete,
  kvGetFavicon,
  kvGetJson,
  kvPutFavicon,
  kvPutJson,
} from '../src/worker/cache';
import { getAllAppConfig, getAppConfig } from '../src/worker/config';
import { buildAdminCostsReport } from '../src/shared/costs';

function createMockR2Bucket() {
  const objects = new Map<string, Uint8Array>();
  const bucket = {
    async put(key: string, value: ArrayBuffer | Uint8Array | string) {
      if (typeof value === 'string') {
        objects.set(key, new TextEncoder().encode(value));
      } else if (value instanceof Uint8Array) {
        objects.set(key, new Uint8Array(value));
      } else {
        objects.set(key, new Uint8Array(value));
      }
      return null;
    },
    async get(key: string) {
      const data = objects.get(key);
      if (!data) return null;
      return {
        async arrayBuffer() {
          const copy = new Uint8Array(data.byteLength);
          copy.set(data);
          return copy.buffer;
        },
      };
    },
  } as unknown as R2Bucket;
  return { bucket, objects };
}

function createMockKvNamespace() {
  const entries = new Map<string, { value: string | ArrayBuffer; metadata?: unknown }>();
  const kv = {
    async get(key: string, type?: 'text' | 'arrayBuffer') {
      const entry = entries.get(key);
      if (!entry) return null;
      if (type === 'arrayBuffer') {
        return entry.value instanceof ArrayBuffer ? entry.value : null;
      }
      return typeof entry.value === 'string' ? entry.value : null;
    },
    async getWithMetadata(key: string, type?: 'text' | 'arrayBuffer') {
      const entry = entries.get(key);
      if (!entry) return { value: null, metadata: null };
      if (type === 'arrayBuffer') {
        return {
          value: entry.value instanceof ArrayBuffer ? entry.value : null,
          metadata: entry.metadata ?? null,
        };
      }
      return {
        value: typeof entry.value === 'string' ? entry.value : null,
        metadata: entry.metadata ?? null,
      };
    },
    async put(key: string, value: string | ArrayBuffer, opts?: { metadata?: unknown }) {
      entries.set(key, { value, metadata: opts?.metadata });
    },
    async delete(key: string) {
      entries.delete(key);
    },
  } as unknown as KVNamespace;
  return { kv, entries };
}

describe('R2 article content store (wellspring-content)', () => {
  it('compresses article HTML with gzip and round-trips Unicode & HTML faithfully', async () => {
    const sample = {
      contentHtml: '<p>Hello <strong>Wellspring</strong> 🚀 — café &amp; résumé</p>'.repeat(20),
      fullContentHtml: '<article><h1>Extracted</h1><p>Full text body</p></article>',
    };

    const compressed = await gzipJson(sample);
    // Verify gzip magic header bytes (1f 8b) and actual compression ratio
    expect(compressed[0]).toBe(0x1f);
    expect(compressed[1]).toBe(0x8b);
    expect(compressed.byteLength).toBeLessThan(JSON.stringify(sample).length);

    const decoded = await gunzipJson(compressed);
    expect(decoded).toEqual(sample);
  });

  it('stores, reads, batch-hydrates, and merges full-text extractions without losing RSS HTML', async () => {
    const { bucket, objects } = createMockR2Bucket();

    const putMeta = await putArticleBody(bucket, 'art-1', {
      contentHtml: '<p>Original RSS content</p>',
      fullContentHtml: null,
    });
    expect(putMeta.hasContent).toBe(true);
    expect(putMeta.hasFullContent).toBe(false);
    expect(putMeta.bytes).toBeGreaterThan(0);
    expect(objects.has(articleBodyKey('art-1'))).toBe(true);

    // Empty article skips R2 write cleanly
    const emptyMeta = await putArticleBody(bucket, 'art-empty', {
      contentHtml: '   ',
      fullContentHtml: null,
    });
    expect(emptyMeta).toEqual({ bytes: 0, hasContent: false, hasFullContent: false });
    expect(objects.has(articleBodyKey('art-empty'))).toBe(false);

    // Full-text extraction merges without clobbering original RSS contentHtml
    const mergedMeta = await mergeAndPutFullContent(
      bucket,
      'art-1',
      '<article><p>Extracted full text</p></article>'
    );
    expect(mergedMeta.hasContent).toBe(true);
    expect(mergedMeta.hasFullContent).toBe(true);

    const fetched = await getArticleBody(bucket, 'art-1');
    expect(fetched).toEqual({
      contentHtml: '<p>Original RSS content</p>',
      fullContentHtml: '<article><p>Extracted full text</p></article>',
    });

    await putArticleBody(bucket, 'art-2', {
      contentHtml: '<p>Second article</p>',
      fullContentHtml: null,
    });

    const batch = await getArticleBodiesBatch(bucket, ['art-1', 'art-2', 'art-missing', 'art-1']);
    expect(batch.size).toBe(2);
    expect(batch.get('art-1')?.fullContentHtml).toContain('Extracted full text');
    expect(batch.get('art-2')?.contentHtml).toBe('<p>Second article</p>');
  });
});

describe('KV cache helpers & OPS_DB config caching (wellspring-cache + wellspring-ops)', () => {
  it('round-trips JSON and binary favicons with content-type metadata in CACHE_KV', async () => {
    const { kv } = createMockKvNamespace();

    await kvPutJson(kv, CACHE_KEYS.popularArticles(7, 40), [{ articleId: 'a1' }], 600);
    expect(await kvGetJson<Array<{ articleId: string }>>(kv, CACHE_KEYS.popularArticles(7, 40))).toEqual([
      { articleId: 'a1' },
    ]);

    await kvDelete(kv, CACHE_KEYS.popularArticles(7, 40));
    expect(await kvGetJson(kv, CACHE_KEYS.popularArticles(7, 40))).toBeNull();

    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer;
    await kvPutFavicon(kv, 'feed-42', pngBytes, 'image/png');
    const cachedFavicon = await kvGetFavicon(kv, 'feed-42');
    expect(cachedFavicon?.contentType).toBe('image/png');
    expect(new Uint8Array(cachedFavicon!.bytes)).toEqual(new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
  });

  it('caches OPS_DB app_config reads in CACHE_KV so subsequent reads hit zero D1 queries', async () => {
    const { kv } = createMockKvNamespace();
    let dbQueries = 0;

    const opsDb = {
      prepare() {
        return {
          bind() {
            return this;
          },
          async all() {
            dbQueries++;
            return {
              results: [{ key: 'feeds.cron_batch_size', value_json: '40' }],
            };
          },
          async first() {
            dbQueries++;
            return { value_json: '40' };
          },
        };
      },
    } as unknown as D1Database;

    const all1 = await getAllAppConfig(opsDb, kv);
    expect(all1['feeds.cron_batch_size']).toBe(40);
    expect(dbQueries).toBe(1);

    // Second read should come straight from CACHE_KV with zero additional OPS_DB queries
    const single = await getAppConfig(opsDb, 'feeds.cron_batch_size', kv);
    expect(single).toBe(40);
    expect(dbQueries).toBe(1);
  });
});

describe('Admin cost report R2 & OPS_DB tracking', () => {
  it('tracks R2 storage/ops free tiers and overages separately from D1 core + analytics + ops', () => {
    const report = buildAdminCostsReport({
      totalUsers: 1000,
      freeUsers: 700,
      plusUsers: 250,
      proUsers: 50,
      activeUsers30d: 800,
      totalFeeds: 1500,
      totalArticles: 1_000_000,
      articlesLast30d: 40_000,
      mainDbEstimatedBytes: 600 * 1024 * 1024, // 0.6 GB core D1
      avgArticleDiskBytes: 650,
      userArticlesUpdated30d: 300_000,
      telemetryEventsTotal: 2_000_000,
      telemetryEvents30d: 180_000,
      analyticsDbEstimatedBytes: 500 * 1024 * 1024, // 0.5 GB analytics D1
      opsDbEstimatedBytes: 2 * 1024 * 1024, // 2 MB ops D1
      r2ContentEstimatedBytes: 15 * 1024 * 1024 * 1024, // 15 GB R2 -> 5 GB over 10 GB free -> $0.08/mo
      estR2ClassAOps30d: 40_000,
      estR2ClassBOps30d: 3_000_000,
      estWorkerRequests30d: 2_200_000,
      estD1Reads30d: 1_000_000_000,
      estD1Writes30d: 2_000_000,
    });

    const r2Line = report.lineItems.find((i) => i.id === 'r2_storage');
    expect(r2Line).toBeDefined();
    expect(r2Line?.monthlyUsd).toBe(0.08);
    expect(r2Line?.isOverage).toBe(true);

    const r2Quota = report.quotas.find((q) => q.id === 'r2_storage_free');
    expect(r2Quota).toBeDefined();
    expect(r2Quota?.used).toBe(15);
    expect(r2Quota?.limit).toBe(10);

    const coreQuota = report.quotas.find((q) => q.id === 'main_db_cap');
    expect(coreQuota?.label).toContain('wellspring-core');
  });
});
