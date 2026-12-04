import {
  DEFAULT_PREFERENCES,
  MARK_UNREAD_MAX_AGE_MS,
  canMarkArticleUnread,
  getPlanLimits,
  sanitizeFolderIcon,
  type Article,
  type FilterMode,
  type Folder,
  type SavedSearch,
  type SidebarSnapshot,
  type SortOrder,
  type StreamTarget,
  type Subscription,
  type Tag,
  type User,
  type UserPreferences,
  type ViewMode,
} from '../../shared/types';
import { queryOfflineArticles } from './offline-store';

export interface DemoDataset {
  version: number;
  folders: Array<{ id: string; name: string; sortOrder: number }>;
  feeds: Array<{
    id: string;
    subscriptionId: string;
    folderId: string | null;
    title: string;
    url: string;
    siteUrl: string;
    iconUrl: string | null;
    sortOrder: number;
  }>;
  tags: Array<{ id: string; name: string; color: string }>;
  savedSearches: Array<{ id: string; name: string; query: string }>;
  articles: Array<{
    id: string;
    feedId: string;
    url: string;
    title: string;
    author: string | null;
    summary: string;
    contentHtml: string;
    fullContentHtml: string | null;
    thumbnailUrl: string | null;
    ageMinutes: number;
    isRead: boolean;
    isStarred: boolean;
    isReadLater: boolean;
    tagIds: string[];
  }>;
}

export class DemoReadOnlyError extends Error {
  status: number;
  constructor(message = 'Demo mode is read-only — create a free account to use this feature.', status = 403) {
    super(message);
    this.name = 'DemoReadOnlyError';
    this.status = status;
  }
}

/**
 * Isolated in-memory DemoStore instantiated fresh per visitor session.
 * Never persists to D1, localStorage, or IndexedDB.
 */
export class DemoStore {
  private user: User;
  private folders: Folder[];
  private subscriptions: Subscription[];
  private tags: Tag[];
  private savedSearches: SavedSearch[];
  private articles: Article[];
  private nextId = 1;

  constructor(dataset: DemoDataset, now = Date.now()) {
    this.user = {
      id: 'demo-user',
      email: 'demo@wellspring.app',
      username: 'Demo Reader',
      handle: 'demo',
      bio: 'Exploring the open web with Wellspring Reader.',
      profilePublic: false,
      profileShowBlogroll: false,
      profileShowStarred: false,
      profileShowStats: false,
      isAdmin: false,
      plan: 'pro',
      planStatus: 'active',
      planExpiresAt: null,
      preferences: { ...DEFAULT_PREFERENCES },
      createdAt: now - 30 * 86_400_000,
    };

    const tagMap = new Map<string, { id: string; name: string; color: string }>();
    this.tags = dataset.tags.map((t) => {
      tagMap.set(t.id, t);
      return { id: t.id, name: t.name, color: t.color, viewMode: null, articleCount: 0 };
    });

    this.folders = dataset.folders.map((f) => ({
      id: f.id,
      name: f.name,
      icon: null,
      sortOrder: f.sortOrder,
      collapsed: false,
      viewMode: null,
      unreadCount: 0,
    }));

    const feedMap = new Map<string, DemoDataset['feeds'][number]>();
    this.subscriptions = dataset.feeds.map((f) => {
      feedMap.set(f.id, f);
      return {
        id: f.subscriptionId,
        feedId: f.id,
        folderId: f.folderId,
        title: f.title,
        customTitle: null,
        url: f.url,
        siteUrl: f.siteUrl,
        description: null,
        iconUrl: f.iconUrl,
        sortOrder: f.sortOrder,
        viewMode: null,
        alwaysExtract: false,
        unreadCount: 0,
        lastFetchedAt: now - 5 * 60_000,
        lastError: null,
      };
    });

    this.savedSearches = dataset.savedSearches.map((ss) => ({
      id: ss.id,
      name: ss.name,
      query: ss.query,
      viewMode: null,
      unreadCount: 0,
      createdAt: now - 86_400_000,
    }));

    this.articles = dataset.articles.map((a) => {
      const feed = feedMap.get(a.feedId);
      return {
        id: a.id,
        feedId: a.feedId,
        feedTitle: feed?.title ?? 'Demo Feed',
        feedIconUrl: feed?.iconUrl ?? null,
        feedSiteUrl: feed?.siteUrl ?? null,
        folderId: feed?.folderId ?? null,
        url: a.url,
        title: a.title,
        author: a.author,
        summary: a.summary,
        contentHtml: a.contentHtml,
        fullContentHtml: a.fullContentHtml,
        thumbnailUrl: a.thumbnailUrl,
        publishedAt: now - a.ageMinutes * 60_000,
        isRead: a.isRead,
        isStarred: a.isStarred,
        isReadLater: a.isReadLater,
        isMuted: false,
        tags: a.tagIds
          .map((tid) => tagMap.get(tid))
          .filter((t): t is { id: string; name: string; color: string } => Boolean(t)),
      };
    });
  }

  getUser(): User {
    return { ...this.user, preferences: { ...this.user.preferences } };
  }

  getSidebar(): SidebarSnapshot {
    const unreadByFeed = new Map<string, number>();
    const unreadByFolder = new Map<string, number>();
    const countByTag = new Map<string, number>();
    let allUnread = 0;
    let starred = 0;
    let readLater = 0;
    let today = 0;
    const dayAgo = Date.now() - 24 * 60 * 60 * 1000;

    for (const a of this.articles) {
      if (a.isStarred) starred++;
      if (a.isReadLater) readLater++;
      if (!a.isRead && !a.isMuted) {
        allUnread++;
        if (a.publishedAt >= dayAgo) today++;
        unreadByFeed.set(a.feedId, (unreadByFeed.get(a.feedId) ?? 0) + 1);
        if (a.folderId) {
          unreadByFolder.set(a.folderId, (unreadByFolder.get(a.folderId) ?? 0) + 1);
        }
      }
      for (const t of a.tags) {
        countByTag.set(t.id, (countByTag.get(t.id) ?? 0) + 1);
      }
    }

    const savedSearches = this.savedSearches.map((ss) => {
      const matches = queryOfflineArticles(this.articles, {
        stream: { type: 'all' },
        filter: 'unread',
        sort: 'newest',
        q: ss.query,
      });
      return { ...ss, unreadCount: matches.length };
    });

    return {
      folders: this.folders.map((f) => ({
        ...f,
        unreadCount: unreadByFolder.get(f.id) ?? 0,
      })),
      subscriptions: this.subscriptions.map((s) => ({
        ...s,
        unreadCount: unreadByFeed.get(s.feedId) ?? 0,
      })),
      tags: this.tags.map((t) => ({
        ...t,
        articleCount: countByTag.get(t.id) ?? 0,
      })),
      savedSearches,
      counts: { allUnread, starred, readLater, today },
    };
  }

  private parseBody(init?: RequestInit): Record<string, unknown> {
    if (!init?.body || typeof init.body !== 'string') return {};
    try {
      return JSON.parse(init.body) as Record<string, unknown>;
    } catch {
      return {};
    }
  }

  private buildStreamFromParams(streamType: string, streamId?: string): StreamTarget {
    if (streamType === 'dashboard') return { type: 'dashboard' };
    if (streamType === 'starred') return { type: 'starred' };
    if (streamType === 'read_later') return { type: 'read_later' };
    if (streamType === 'folder' && streamId) return { type: 'folder', id: streamId };
    if (streamType === 'feed' && streamId) return { type: 'feed', id: streamId };
    if (streamType === 'tag' && streamId) return { type: 'tag', id: streamId };
    if (streamType === 'saved_search' && streamId) return { type: 'saved_search', id: streamId };
    return { type: 'all' };
  }

  private queryArticlesForStream(
    stream: StreamTarget,
    filter: FilterMode,
    sort: SortOrder,
    q?: string
  ): Article[] {
    if (stream.type === 'saved_search') {
      const ss = this.savedSearches.find((s) => s.id === stream.id);
      if (!ss) return [];
      const combinedQ = q ? `${ss.query} ${q}` : ss.query;
      return queryOfflineArticles(this.articles, {
        stream: { type: 'all' },
        filter,
        sort,
        q: combinedQ,
      });
    }
    return queryOfflineArticles(this.articles, { stream, filter, sort, q });
  }

  /**
   * Single choke point handling every `/api/*` request while Demo Mode is active.
   * Any unhandled write fails closed with `DemoReadOnlyError` and NEVER touches the network.
   */
  async handleRequest<T>(path: string, init?: RequestInit): Promise<T> {
    const method = (init?.method || 'GET').toUpperCase();
    const url = new URL(path, 'https://demo.local');
    const pathname = url.pathname;
    const body = this.parseBody(init);

    // Auth & Preferences
    if (pathname === '/api/auth/me' && method === 'GET') {
      return { user: this.getUser(), devPlanSwitchEnabled: false } as T;
    }
    if (pathname === '/api/auth/logout' && method === 'POST') {
      return { ok: true } as T;
    }
    if (pathname === '/api/auth/preferences' && method === 'PATCH') {
      this.user = {
        ...this.user,
        preferences: { ...this.user.preferences, ...(body as Partial<UserPreferences>) },
      };
      return { preferences: { ...this.user.preferences } } as T;
    }
    if (pathname === '/api/auth/plan' && method === 'GET') {
      return {
        plan: this.user.plan,
        planStatus: this.user.planStatus,
        planExpiresAt: null,
        limits: getPlanLimits(this.user.plan),
        usage: {
          feeds: this.subscriptions.length,
          folders: this.folders.length,
          tags: this.tags.length,
          rules: 0,
          extractionsToday: 0,
        },
        devPlanSwitchEnabled: false,
      } as T;
    }
    if (pathname === '/api/auth/fever' && method === 'GET') {
      return {
        enabled: false,
        allowed: false,
        endpointUrl: 'https://wellspring.app/api/fever',
        greaderEndpointUrl: 'https://wellspring.app/api/greader',
        email: this.user.email,
      } as T;
    }
    if (pathname === '/api/newsletters' && method === 'GET') {
      return {
        allowed: true,
        domain: 'wellspring.app',
        inboxes: [],
        devSimulateEnabled: false,
      } as T;
    }

    // Sidebar
    if (pathname === '/api/sidebar' && method === 'GET') {
      return this.getSidebar() as T;
    }

    // Subscriptions (local viewMode / alwaysExtract / rename / folder move)
    const subMatch = pathname.match(/^\/api\/subscriptions\/([^/]+)$/);
    if (subMatch && method === 'PATCH') {
      const subId = decodeURIComponent(subMatch[1]);
      this.subscriptions = this.subscriptions.map((s) => {
        if (s.id !== subId) return s;
        const nextFolderId = body.folderId !== undefined ? (body.folderId as string | null) : s.folderId;
        const nextCustomTitle =
          body.customTitle !== undefined ? (body.customTitle as string | null) : s.customTitle;
        const nextTitle = nextCustomTitle?.trim() || s.title;
        if (nextFolderId !== s.folderId || nextTitle !== s.title) {
          this.articles = this.articles.map((a) =>
            a.feedId === s.feedId ? { ...a, folderId: nextFolderId, feedTitle: nextTitle } : a
          );
        }
        return {
          ...s,
          folderId: nextFolderId,
          customTitle: nextCustomTitle,
          title: nextTitle,
          viewMode: body.viewMode !== undefined ? (body.viewMode as ViewMode | null) : s.viewMode,
          alwaysExtract:
            typeof body.alwaysExtract === 'boolean' ? body.alwaysExtract : s.alwaysExtract,
        };
      });
      return { sidebar: this.getSidebar() } as T;
    }

    // Folders
    if (pathname === '/api/folders' && method === 'POST') {
      const name = String(body.name || '').trim();
      if (!name) throw new DemoReadOnlyError('Folder name is required', 400);
      const id = `demo-folder-custom-${this.nextId++}`;
      this.folders.push({
        id,
        name,
        icon: sanitizeFolderIcon(body.icon),
        sortOrder: this.folders.length,
        collapsed: false,
        viewMode: null,
        unreadCount: 0,
      });
      return { id, sidebar: this.getSidebar() } as T;
    }
    const folderMatch = pathname.match(/^\/api\/folders\/([^/]+)$/);
    if (folderMatch && method === 'PATCH') {
      const folderId = decodeURIComponent(folderMatch[1]);
      this.folders = this.folders.map((f) =>
        f.id === folderId
          ? {
              ...f,
              name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : f.name,
              icon: 'icon' in body ? sanitizeFolderIcon(body.icon) : f.icon,
              collapsed: typeof body.collapsed === 'boolean' ? body.collapsed : f.collapsed,
              viewMode: body.viewMode !== undefined ? (body.viewMode as ViewMode | null) : f.viewMode,
            }
          : f
      );
      return { sidebar: this.getSidebar() } as T;
    }
    if (folderMatch && method === 'DELETE') {
      const folderId = decodeURIComponent(folderMatch[1]);
      this.subscriptions = this.subscriptions.map((s) =>
        s.folderId === folderId ? { ...s, folderId: null } : s
      );
      this.folders = this.folders.filter((f) => f.id !== folderId);
      return { sidebar: this.getSidebar() } as T;
    }

    // Articles list
    if (pathname === '/api/articles' && method === 'GET') {
      const stream = this.buildStreamFromParams(
        url.searchParams.get('streamType') || 'all',
        url.searchParams.get('streamId') || undefined
      );
      const filter = (url.searchParams.get('filter') || 'unread') as FilterMode;
      const sort = (url.searchParams.get('sort') || 'newest') as SortOrder;
      const q = url.searchParams.get('q') || undefined;
      const matched = this.queryArticlesForStream(stream, filter, sort, q);
      return { articles: matched.map((a) => ({ ...a })), hasMore: false, nextCursor: null } as T;
    }

    // Unread older count
    if (pathname === '/api/articles/unread-older-count' && method === 'GET') {
      const stream = this.buildStreamFromParams(
        url.searchParams.get('streamType') || 'all',
        url.searchParams.get('streamId') || undefined
      );
      const cutoffMs = Number(url.searchParams.get('olderThanMs')) || Date.now() - MARK_UNREAD_MAX_AGE_MS;
      const unread = this.queryArticlesForStream(stream, 'unread', 'newest');
      const count = unread.filter((a) => a.publishedAt <= cutoffMs).length;
      return { count, cutoffMs } as T;
    }

    // Mark batch read
    if (pathname === '/api/articles/mark-batch-read' && method === 'POST') {
      const ids = new Set<string>(Array.isArray(body.articleIds) ? (body.articleIds as string[]) : []);
      const isRead = body.isRead !== false;
      let updated = 0;
      this.articles = this.articles.map((a) => {
        if (!ids.has(a.id)) return a;
        if (!isRead && !canMarkArticleUnread(a)) return a;
        updated++;
        return { ...a, isRead };
      });
      return { ok: true, updated } as T;
    }

    // Mark all read
    if (pathname === '/api/articles/mark-all-read' && method === 'POST') {
      const stream = this.buildStreamFromParams(
        String(body.streamType || 'all'),
        body.streamId ? String(body.streamId) : undefined
      );
      const olderThanMs = typeof body.olderThanMs === 'number' ? body.olderThanMs : undefined;
      const unreadMatches = this.queryArticlesForStream(stream, 'unread', 'newest').filter(
        (a) => olderThanMs === undefined || a.publishedAt <= olderThanMs
      );
      const restoreUnreadIds = unreadMatches.map((a) => a.id);
      const idSet = new Set(restoreUnreadIds);
      this.articles = this.articles.map((a) => (idSet.has(a.id) ? { ...a, isRead: true } : a));
      return {
        ok: true,
        undo: { kind: 'articles' as const, restoreUnreadIds },
      } as T;
    }

    // Undo mark all read
    if (pathname === '/api/articles/undo-mark-all-read' && method === 'POST') {
      const undo = body.undo as { restoreUnreadIds?: string[] } | undefined;
      const ids = new Set(undo?.restoreUnreadIds ?? []);
      this.articles = this.articles.map((a) => (ids.has(a.id) ? { ...a, isRead: false } : a));
      return { ok: true, restoredStatements: ids.size } as T;
    }

    // Single article actions
    const artActionMatch = pathname.match(/^\/api\/articles\/([^/]+)\/(read|star|read-later|tags|extract)$/);
    if (artActionMatch && method === 'POST') {
      const articleId = decodeURIComponent(artActionMatch[1]);
      const action = artActionMatch[2];
      const target = this.articles.find((a) => a.id === articleId);
      if (!target) throw new DemoReadOnlyError('Article not found', 404);

      if (action === 'read') {
        const isRead = body.isRead !== false;
        if (!isRead && !canMarkArticleUnread(target)) {
          throw new DemoReadOnlyError('Articles 30 days or older cannot be marked unread.', 400);
        }
        target.isRead = isRead;
        return { ok: true, isRead } as T;
      }
      if (action === 'star') {
        const isStarred = body.isStarred !== false;
        target.isStarred = isStarred;
        return { ok: true, isStarred } as T;
      }
      if (action === 'read-later') {
        const isReadLater = body.isReadLater !== false;
        target.isReadLater = isReadLater;
        return { ok: true, isReadLater } as T;
      }
      if (action === 'extract') {
        const fullHtml = target.fullContentHtml || target.contentHtml;
        target.fullContentHtml = fullHtml;
        return { fullContentHtml: fullHtml, cached: true } as T;
      }
      if (action === 'tags') {
        const tagId = String(body.tagId || '');
        const op = body.action === 'remove' ? 'remove' : 'add';
        if (op === 'remove') {
          target.tags = target.tags.filter((t) => t.id !== tagId);
        } else {
          const found = this.tags.find((t) => t.id === tagId);
          if (found && !target.tags.some((t) => t.id === tagId)) {
            target.tags = [...target.tags, { id: found.id, name: found.name, color: found.color }];
          }
        }
        return { tags: target.tags } as T;
      }
    }

    // Single article GET
    const artGetMatch = pathname.match(/^\/api\/articles\/([^/]+)$/);
    if (artGetMatch && method === 'GET') {
      const articleId = decodeURIComponent(artGetMatch[1]);
      const found = this.articles.find((a) => a.id === articleId);
      if (!found) throw new DemoReadOnlyError('Article not found', 404);
      return { article: { ...found } } as T;
    }

    // Tags
    if (pathname === '/api/tags' && method === 'GET') {
      return { tags: this.getSidebar().tags } as T;
    }
    if (pathname === '/api/tags' && method === 'POST') {
      const name = String(body.name || '').trim();
      const color = String(body.color || '#1A56DB');
      if (!name) throw new DemoReadOnlyError('Tag name is required', 400);
      const tag: Tag = {
        id: `demo-tag-custom-${this.nextId++}`,
        name,
        color,
        viewMode: null,
        articleCount: 0,
      };
      this.tags.push(tag);
      return { tag, sidebar: this.getSidebar() } as T;
    }

    // Saved searches
    if (pathname === '/api/saved-searches' && method === 'GET') {
      return { savedSearches: this.getSidebar().savedSearches } as T;
    }
    if (pathname === '/api/saved-searches' && method === 'POST') {
      const name = String(body.name || '').trim();
      const query = String(body.query || '').trim();
      if (!name || !query) throw new DemoReadOnlyError('Name and query are required', 400);
      const savedSearch: SavedSearch = {
        id: `demo-ss-custom-${this.nextId++}`,
        name,
        query,
        viewMode: null,
        unreadCount: 0,
        createdAt: Date.now(),
      };
      this.savedSearches.push(savedSearch);
      return { savedSearch, sidebar: this.getSidebar() } as T;
    }

    // Rules, Telemetry, Discover (read-only / no-op)
    if (pathname === '/api/rules' && method === 'GET') {
      return { rules: [] } as T;
    }
    if (pathname === '/api/telemetry/events' && method === 'POST') {
      return { ok: true, recorded: 0 } as T;
    }
    if (pathname === '/api/discover/popular' && method === 'GET') {
      const windowParam = (url.searchParams.get('window') || '7d') as '24h' | '7d' | '30d';
      const popular = this.articles.slice(0, 6).map((a, i) => ({
        articleId: a.id,
        feedId: a.feedId,
        feedTitle: a.feedTitle,
        feedIconUrl: a.feedIconUrl,
        title: a.title,
        url: a.url,
        summary: a.summary,
        thumbnailUrl: a.thumbnailUrl,
        publishedAt: a.publishedAt,
        score: 100 - i * 11,
        uniqueReaders: 18 - i * 2,
        opens: 42 - i * 5,
        avgReadSec: 95 - i * 8,
        isSubscribed: true,
      }));
      return { window: windowParam, articles: popular } as T;
    }
    if (pathname === '/api/discover/suggestions' && method === 'GET') {
      return { suggestions: [] } as T;
    }

    // Fail closed for all other endpoints (e.g. live feed subscribe/refresh, OPML import, rules write, admin)
    throw new DemoReadOnlyError(
      'Demo mode is read-only — create a free account to add feeds, refresh live sources, or save settings.'
    );
  }
}
