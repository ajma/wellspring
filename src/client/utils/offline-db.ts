import type { Article, SidebarSnapshot, User } from '../../shared/types';
import {
  DEFAULT_OFFLINE_ARTICLE_CAP,
  evictOfflineArticles,
  type PendingOfflineOp,
} from './offline-store';

const DB_NAME = 'wellspring-offline-v1';
const DB_VERSION = 1;
const STORE_META = 'meta';
const STORE_ARTICLES = 'articles';
const STORE_PENDING = 'pending_ops';

export interface OfflineMetaSnapshot {
  userId: string;
  user: User;
  sidebar: SidebarSnapshot | null;
  lastSyncedAt: number | null;
}

function isIndexedDbAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (!isIndexedDbAvailable()) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(STORE_ARTICLES)) {
          db.createObjectStore(STORE_ARTICLES, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_PENDING)) {
          db.createObjectStore(STORE_PENDING, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function runTx<T>(
  db: IDBDatabase,
  storeNames: string[],
  mode: IDBTransactionMode,
  fn: (tx: IDBTransaction) => Promise<T> | T
): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeNames, mode);
    let result: T;
    Promise.resolve(fn(tx))
      .then((val) => {
        result = val;
      })
      .catch(reject);
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

export async function clearOfflineCache(): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;
  try {
    await runTx(db, [STORE_META, STORE_ARTICLES, STORE_PENDING], 'readwrite', (tx) => {
      tx.objectStore(STORE_META).clear();
      tx.objectStore(STORE_ARTICLES).clear();
      tx.objectStore(STORE_PENDING).clear();
    });
  } catch {
    // Best-effort cleanup
  } finally {
    db.close();
  }
}

export async function getOfflineMeta(): Promise<OfflineMetaSnapshot | null> {
  const db = await openOfflineDb();
  if (!db) return null;
  try {
    const row = await runTx(db, [STORE_META], 'readonly', (tx) =>
      reqToPromise<{ key: string; value: OfflineMetaSnapshot } | undefined>(
        tx.objectStore(STORE_META).get('snapshot')
      )
    );
    return row?.value ?? null;
  } catch {
    return null;
  } finally {
    db.close();
  }
}

export async function saveOfflineMeta(patch: {
  user?: User;
  sidebar?: SidebarSnapshot;
  lastSyncedAt?: number;
}): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;
  try {
    const existingRow = await runTx(db, [STORE_META], 'readonly', (tx) =>
      reqToPromise<{ key: string; value: OfflineMetaSnapshot } | undefined>(
        tx.objectStore(STORE_META).get('snapshot')
      )
    );
    const prev = existingRow?.value ?? null;

    // If a different user signs in, wipe the previous user's cache completely
    if (patch.user && prev && prev.userId !== patch.user.id) {
      await runTx(db, [STORE_META, STORE_ARTICLES, STORE_PENDING], 'readwrite', (tx) => {
        tx.objectStore(STORE_META).clear();
        tx.objectStore(STORE_ARTICLES).clear();
        tx.objectStore(STORE_PENDING).clear();
      });
    }

    const baseUser = patch.user ?? prev?.user;
    if (!baseUser) return;

    const next: OfflineMetaSnapshot = {
      userId: baseUser.id,
      user: baseUser,
      sidebar: patch.sidebar ?? (prev && prev.userId === baseUser.id ? prev.sidebar : null),
      lastSyncedAt:
        patch.lastSyncedAt ?? (prev && prev.userId === baseUser.id ? prev.lastSyncedAt : null),
    };

    await runTx(db, [STORE_META], 'readwrite', (tx) => {
      tx.objectStore(STORE_META).put({ key: 'snapshot', value: next });
    });
  } catch {
    // Non-fatal
  } finally {
    db.close();
  }
}

export async function getAllOfflineArticles(): Promise<Article[]> {
  const db = await openOfflineDb();
  if (!db) return [];
  try {
    const rows = await runTx(db, [STORE_ARTICLES], 'readonly', (tx) =>
      reqToPromise<Article[]>(tx.objectStore(STORE_ARTICLES).getAll())
    );
    return rows ?? [];
  } catch {
    return [];
  } finally {
    db.close();
  }
}

export async function upsertOfflineArticles(
  incoming: Article[],
  maxCount = DEFAULT_OFFLINE_ARTICLE_CAP
): Promise<number> {
  if (incoming.length === 0) return 0;
  const db = await openOfflineDb();
  if (!db) return 0;
  try {
    const existing = await runTx(db, [STORE_ARTICLES], 'readonly', (tx) =>
      reqToPromise<Article[]>(tx.objectStore(STORE_ARTICLES).getAll())
    );
    const merged = new Map<string, Article>();
    for (const a of existing ?? []) merged.set(a.id, a);
    for (const a of incoming) {
      const prev = merged.get(a.id);
      merged.set(a.id, {
        ...a,
        // Preserve previously extracted fullContentHtml if the incoming list payload omitted it
        fullContentHtml: a.fullContentHtml ?? prev?.fullContentHtml ?? null,
      });
    }
    const kept = evictOfflineArticles(Array.from(merged.values()), maxCount);
    const keptIds = new Set(kept.map((a) => a.id));

    await runTx(db, [STORE_ARTICLES], 'readwrite', (tx) => {
      const store = tx.objectStore(STORE_ARTICLES);
      for (const a of existing ?? []) {
        if (!keptIds.has(a.id)) store.delete(a.id);
      }
      for (const a of kept) {
        store.put(a);
      }
    });
    return kept.length;
  } catch {
    return 0;
  } finally {
    db.close();
  }
}

export async function enqueuePendingOp(op: PendingOfflineOp): Promise<number> {
  const db = await openOfflineDb();
  if (!db) return 0;
  try {
    await runTx(db, [STORE_PENDING], 'readwrite', (tx) => {
      tx.objectStore(STORE_PENDING).put(op);
    });
    const all = await runTx(db, [STORE_PENDING], 'readonly', (tx) =>
      reqToPromise<PendingOfflineOp[]>(tx.objectStore(STORE_PENDING).getAll())
    );
    return (all ?? []).length;
  } catch {
    return 0;
  } finally {
    db.close();
  }
}

export async function getPendingOps(): Promise<PendingOfflineOp[]> {
  const db = await openOfflineDb();
  if (!db) return [];
  try {
    const all = await runTx(db, [STORE_PENDING], 'readonly', (tx) =>
      reqToPromise<PendingOfflineOp[]>(tx.objectStore(STORE_PENDING).getAll())
    );
    return (all ?? []).sort((a, b) => a.clientUpdatedAt - b.clientUpdatedAt);
  } catch {
    return [];
  } finally {
    db.close();
  }
}

export async function clearPendingOps(): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;
  try {
    await runTx(db, [STORE_PENDING], 'readwrite', (tx) => {
      tx.objectStore(STORE_PENDING).clear();
    });
  } catch {
    // Non-fatal
  } finally {
    db.close();
  }
}

export async function getOfflineStats(): Promise<{
  articleCount: number;
  pendingCount: number;
  lastSyncedAt: number | null;
}> {
  const db = await openOfflineDb();
  if (!db) return { articleCount: 0, pendingCount: 0, lastSyncedAt: null };
  try {
    const [articleCount, pendingCount, metaRow] = await runTx(
      db,
      [STORE_ARTICLES, STORE_PENDING, STORE_META],
      'readonly',
      async (tx) => {
        const aCount = await reqToPromise<number>(tx.objectStore(STORE_ARTICLES).count());
        const pCount = await reqToPromise<number>(tx.objectStore(STORE_PENDING).count());
        const meta = await reqToPromise<{ key: string; value: OfflineMetaSnapshot } | undefined>(
          tx.objectStore(STORE_META).get('snapshot')
        );
        return [aCount, pCount, meta] as const;
      }
    );
    return {
      articleCount: Number(articleCount || 0),
      pendingCount: Number(pendingCount || 0),
      lastSyncedAt: metaRow?.value.lastSyncedAt ?? null,
    };
  } catch {
    return { articleCount: 0, pendingCount: 0, lastSyncedAt: null };
  } finally {
    db.close();
  }
}
