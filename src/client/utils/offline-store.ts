import type { Article, FilterMode, SortOrder, StreamTarget } from '../../shared/types';

export type PendingOfflineOp =
  | {
      id: string;
      kind: 'read';
      articleId: string;
      isRead: boolean;
      clientUpdatedAt: number;
    }
  | {
      id: string;
      kind: 'star';
      articleId: string;
      isStarred: boolean;
      clientUpdatedAt: number;
    }
  | {
      id: string;
      kind: 'read_later';
      articleId: string;
      isReadLater: boolean;
      clientUpdatedAt: number;
    }
  | {
      id: string;
      kind: 'mark_batch_read';
      articleIds: string[];
      isRead: boolean;
      clientUpdatedAt: number;
    }
  | {
      id: string;
      kind: 'mark_all_read';
      stream: StreamTarget;
      olderThanMs?: number;
      clientUpdatedAt: number;
    };

export type PendingOfflineOpInput =
  | { kind: 'read'; articleId: string; isRead: boolean; clientUpdatedAt: number }
  | { kind: 'star'; articleId: string; isStarred: boolean; clientUpdatedAt: number }
  | { kind: 'read_later'; articleId: string; isReadLater: boolean; clientUpdatedAt: number }
  | { kind: 'mark_batch_read'; articleIds: string[]; isRead: boolean; clientUpdatedAt: number }
  | { kind: 'mark_all_read'; stream: StreamTarget; olderThanMs?: number; clientUpdatedAt: number };

export const DEFAULT_OFFLINE_ARTICLE_CAP = 500;

/**
 * Coalesces redundant single-article mutations in a FIFO queue so toggling
 * read/star/read-later multiple times offline only replays the final state
 * (carrying the latest `clientUpdatedAt` for server-side LWW conflict resolution).
 */
export function coalescePendingOps(ops: PendingOfflineOp[]): PendingOfflineOp[] {
  const sorted = [...ops].sort((a, b) => a.clientUpdatedAt - b.clientUpdatedAt);
  const lastIndexByKey = new Map<string, number>();

  for (let i = 0; i < sorted.length; i++) {
    const op = sorted[i];
    if (op.kind === 'read' || op.kind === 'star' || op.kind === 'read_later') {
      lastIndexByKey.set(`${op.kind}:${op.articleId}`, i);
    }
  }

  return sorted.filter((op, idx) => {
    if (op.kind === 'read' || op.kind === 'star' || op.kind === 'read_later') {
      return lastIndexByKey.get(`${op.kind}:${op.articleId}`) === idx;
    }
    return true;
  });
}

function matchesStreamForMarkAll(article: Article, stream: StreamTarget): boolean {
  switch (stream.type) {
    case 'all':
    case 'dashboard':
      return true;
    case 'feed':
      return article.feedId === stream.id;
    case 'folder':
      return article.folderId === stream.id;
    case 'starred':
      return article.isStarred;
    case 'read_later':
      return article.isReadLater;
    case 'tag':
      return article.tags.some((t) => t.id === stream.id);
    case 'saved_search':
      return false;
  }
}

/**
 * Applies queued offline mutations in chronological order on top of cached articles
 * so local UI state stays consistent across offline reloads.
 */
export function applyPendingOpsToArticles(
  articles: Article[],
  ops: PendingOfflineOp[]
): Article[] {
  if (ops.length === 0) return articles;
  const sortedOps = [...ops].sort((a, b) => a.clientUpdatedAt - b.clientUpdatedAt);
  const map = new Map<string, Article>(articles.map((a) => [a.id, { ...a }]));

  for (const op of sortedOps) {
    if (op.kind === 'read') {
      const a = map.get(op.articleId);
      if (a) a.isRead = op.isRead;
    } else if (op.kind === 'star') {
      const a = map.get(op.articleId);
      if (a) a.isStarred = op.isStarred;
    } else if (op.kind === 'read_later') {
      const a = map.get(op.articleId);
      if (a) a.isReadLater = op.isReadLater;
    } else if (op.kind === 'mark_batch_read') {
      for (const id of op.articleIds) {
        const a = map.get(id);
        if (a) a.isRead = op.isRead;
      }
    } else if (op.kind === 'mark_all_read') {
      const cutoff = op.olderThanMs ?? op.clientUpdatedAt;
      for (const a of map.values()) {
        if (matchesStreamForMarkAll(a, op.stream) && a.publishedAt <= cutoff) {
          a.isRead = true;
        }
      }
    }
  }

  return Array.from(map.values());
}

/**
 * Queries cached articles locally with the same stream/filter/sort/search semantics as the Worker API.
 */
export function queryOfflineArticles(
  articles: Article[],
  params: {
    stream: StreamTarget;
    filter: FilterMode;
    sort: SortOrder;
    q?: string;
    now?: number;
  }
): Article[] {
  const now = params.now ?? Date.now();
  const query = (params.q || '').trim().toLowerCase();

  const filtered = articles.filter((a) => {
    if (params.stream.type === 'starred') {
      if (!a.isStarred) return false;
    } else if (params.stream.type === 'read_later') {
      if (!a.isReadLater) return false;
    } else {
      if (a.isMuted) return false;
      if (params.stream.type === 'dashboard') {
        if (a.publishedAt < now - 48 * 60 * 60 * 1000) return false;
      } else if (params.stream.type === 'feed') {
        if (a.feedId !== params.stream.id) return false;
      } else if (params.stream.type === 'folder') {
        if (a.folderId !== params.stream.id) return false;
      } else if (params.stream.type === 'tag') {
        const tagId = params.stream.id;
        if (!a.tags.some((t) => t.id === tagId)) return false;
      }
      if (params.filter === 'unread' && a.isRead) {
        return false;
      }
    }

    if (query) {
      const haystack = `${a.title} ${a.summary ?? ''} ${a.author ?? ''} ${a.feedTitle}`.toLowerCase();
      if (!haystack.includes(query)) return false;
    }

    return true;
  });

  filtered.sort((a, b) =>
    params.sort === 'oldest' ? a.publishedAt - b.publishedAt : b.publishedAt - a.publishedAt
  );

  return filtered;
}

/**
 * Keeps up to `maxCount` cached articles, protecting Starred & Read Later items first,
 * then newest unread articles, then newest read articles.
 */
export function evictOfflineArticles(
  articles: Article[],
  maxCount = DEFAULT_OFFLINE_ARTICLE_CAP
): Article[] {
  if (articles.length <= maxCount) return articles;

  const saved: Article[] = [];
  const unread: Article[] = [];
  const read: Article[] = [];

  for (const a of articles) {
    if (a.isStarred || a.isReadLater) saved.push(a);
    else if (!a.isRead) unread.push(a);
    else read.push(a);
  }

  saved.sort((a, b) => b.publishedAt - a.publishedAt);
  unread.sort((a, b) => b.publishedAt - a.publishedAt);
  read.sort((a, b) => b.publishedAt - a.publishedAt);

  if (saved.length >= maxCount) {
    return saved.slice(0, maxCount);
  }

  const remainingAfterSaved = maxCount - saved.length;
  const keptUnread = unread.slice(0, remainingAfterSaved);
  const remainingAfterUnread = remainingAfterSaved - keptUnread.length;
  const keptRead = remainingAfterUnread > 0 ? read.slice(0, remainingAfterUnread) : [];

  return [...saved, ...keptUnread, ...keptRead];
}
