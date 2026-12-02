import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Loader2, Inbox, Undo2 } from 'lucide-react';
import {
  DEFAULT_PREFERENCES,
  canMarkArticleUnread,
  type Article,
  type FilterMode,
  type PlanTier,
  type SidebarSnapshot,
  type StreamTarget,
  type User,
  type UserPreferences,
  type ViewMode,
} from '../shared/types';
import { VIEW_LABELS } from '../shared/shortcuts';
import { api, type MarkAllReadUndoPayload } from './api';
import { openUrlInNewTab } from './utils/format';
import {
  buildReaderUrl,
  getAuthPathMode,
  isAdminPath,
  isHomePath,
  isPricingPath,
  parseReaderUrl,
} from './utils/router';
import { AuthScreen } from './components/AuthScreen';
import { HomePage } from './components/HomePage';
import { PricingPage } from './components/PricingPage';
import { AdminPage } from './components/AdminPage';
import { Sidebar, buildSidebarNavItems, streamKey } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { DashboardView } from './components/DashboardView';
import { ListView } from './components/views/ListView';
import { ExpandedView } from './components/views/ExpandedView';
import { ColumnView } from './components/views/ColumnView';
import { CardView } from './components/views/CardView';
import { MagazineView } from './components/views/MagazineView';
import { ArticleModal } from './components/ArticleModal';
import { TagPopover } from './components/TagPopover';
import { QuickAccessModal, type QuickAccessScope } from './components/QuickAccessModal';
import { ShortcutsModal } from './components/ShortcutsModal';
import { AddFeedModal } from './components/AddFeedModal';
import { RulesModal } from './components/RulesModal';
import { PreferencesModal } from './components/PreferencesModal';
import { ToastStack, type ToastAction, type ToastItem } from './components/ToastStack';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { useMarkReadOnScroll } from './hooks/useMarkReadOnScroll';
import { useReadingTelemetry, type ActiveReadingTarget } from './hooks/useReadingTelemetry';
import type { PopularArticle, TelemetrySurface } from '../shared/telemetry';

const EMPTY_SIDEBAR: SidebarSnapshot = {
  folders: [],
  subscriptions: [],
  tags: [],
  savedSearches: [],
  counts: { allUnread: 0, starred: 0, readLater: 0, today: 0 },
};

export const App: React.FC = () => {
  const initialRouteRef = useRef(
    typeof window !== 'undefined'
      ? parseReaderUrl(window.location.pathname, window.location.search)
      : parseReaderUrl('/', '')
  );

  const [authChecked, setAuthChecked] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [devPlanSwitchEnabled, setDevPlanSwitchEnabled] = useState(false);
  const [showPricing, setShowPricing] = useState<boolean>(() =>
    typeof window !== 'undefined' ? isPricingPath(window.location.pathname) : false
  );
  const [showAdmin, setShowAdmin] = useState<boolean>(() =>
    typeof window !== 'undefined' ? isAdminPath(window.location.pathname) : false
  );
  const [showMarketingHome, setShowMarketingHome] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? (window.location.pathname.replace(/\/+$/, '') || '/') === '/home'
      : false
  );
  const [showAuthScreen, setShowAuthScreen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    if (isPricingPath(window.location.pathname) || isHomePath(window.location.pathname)) {
      return false;
    }
    return true;
  });
  const [authInitialMode, setAuthInitialMode] = useState<'login' | 'register'>(() =>
    typeof window !== 'undefined' ? getAuthPathMode(window.location.pathname) ?? 'login' : 'login'
  );
  const [preferences, setPreferences] = useState<UserPreferences>(DEFAULT_PREFERENCES);
  const [sidebar, setSidebar] = useState<SidebarSnapshot>(EMPTY_SIDEBAR);
  const [sidebarLoaded, setSidebarLoaded] = useState(false);

  // Stream & article state (initialized from current URL)
  const [activeStream, setActiveStream] = useState<StreamTarget>(initialRouteRef.current.stream);
  const [urlViewOverride, setUrlViewOverride] = useState<ViewMode | null>(
    initialRouteRef.current.view
  );
  const [highlightedSidebarKey, setHighlightedSidebarKey] = useState<string | null>(null);
  const [articles, setArticles] = useState<Article[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingArticles, setLoadingArticles] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingStarter, setLoadingStarter] = useState(false);

  // Selection & reading state
  const [selectedIndex, setSelectedIndex] = useState<number>(-1);
  const [expandedArticleId, setExpandedArticleId] = useState<string | null>(null);
  const [overlayOpen, setOverlayOpen] = useState(false);
  const [extractedIds, setExtractedIds] = useState<Set<string>>(() => new Set());
  const [extractingId, setExtractingId] = useState<string | null>(null);

  // Committed full-text search query (only updated on explicit <Enter> submit or clear)
  const [searchQuery, setSearchQuery] = useState(initialRouteRef.current.q);
  const [activeChord, setActiveChord] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  // Router sync refs
  const pendingArticleIdRef = useRef<string | null>(initialRouteRef.current.articleId);
  const isApplyingPopstateRef = useRef<boolean>(false);
  const hasNormalizedUrlRef = useRef<boolean>(false);
  const prevSyncedSearchRef = useRef<string>(initialRouteRef.current.q);

  // Modals & responsive mobile drawer
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 767px)').matches : false
  );
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [quickAccessScope, setQuickAccessScope] = useState<QuickAccessScope | null>(null);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showAddFeed, setShowAddFeed] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [showPreferences, setShowPreferences] = useState(false);
  const [tagPopoverArticleId, setTagPopoverArticleId] = useState<string | null>(null);
  const [pendingMarkAllConfirm, setPendingMarkAllConfirm] = useState<{
    stream: StreamTarget;
    title: string;
    count: number;
    approximate: boolean;
  } | null>(null);
  const [lastMarkAllUndo, setLastMarkAllUndo] = useState<{
    streamKey: string;
    title: string;
    undo: MarkAllReadUndoPayload;
  } | null>(null);
  const [undoingMarkAll, setUndoingMarkAll] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = () => {
      setIsMobile(mq.matches);
      if (!mq.matches) setMobileSidebarOpen(false);
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Refs for scrolling
  const mainScrollRef = useRef<HTMLDivElement | null>(null);
  const columnReadingPaneRef = useRef<HTMLDivElement | null>(null);
  const modalScrollRef = useRef<HTMLDivElement | null>(null);
  const toastIdRef = useRef(0);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (message: string, options?: { action?: ToastAction; durationMs?: number }) => {
      const id = ++toastIdRef.current;
      const duration = options?.durationMs ?? (options?.action ? 10_000 : 2400);
      setToasts((prev) => [...prev.slice(-2), { id, message, action: options?.action }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, duration);
    },
    []
  );

  // Theme application
  useEffect(() => {
    const apply = () => {
      const mode = preferences.theme;
      const dark =
        mode === 'dark' ||
        (mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    };
    apply();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [preferences.theme]);

  // Initial session check
  useEffect(() => {
    void api
      .me()
      .then((res) => {
        setDevPlanSwitchEnabled(Boolean(res.devPlanSwitchEnabled));
        if (res.user) {
          const initial = initialRouteRef.current;
          setUser(res.user);
          setPreferences({
            ...res.user.preferences,
            filterMode: initial.filter ?? res.user.preferences.filterMode,
            sortOrder: initial.sort ?? res.user.preferences.sortOrder,
          });
        }
      })
      .finally(() => setAuthChecked(true));
  }, []);

  // Load sidebar when authenticated
  const refreshSidebar = useCallback(async () => {
    const snap = await api.getSidebar();
    setSidebar(snap);
    return snap;
  }, []);

  useEffect(() => {
    if (!user) {
      setSidebarLoaded(false);
      return;
    }
    void refreshSidebar()
      .then((snap) => {
        if (snap.subscriptions.length === 0 && initialRouteRef.current.isRoot) {
          setActiveStream({ type: 'dashboard' });
        }
      })
      .finally(() => setSidebarLoaded(true));
  }, [user, refreshSidebar]);

  // Helper to navigate to a stream cleanly (clears URL view override & active search so new stream loads unfiltered)
  const navigateToStream = useCallback((target: StreamTarget) => {
    setUrlViewOverride(null);
    pendingArticleIdRef.current = null;
    setSearchQuery('');
    setActiveStream(target);
    setHighlightedSidebarKey(null);
    setMobileSidebarOpen(false);
  }, []);

  // Compute effective view mode (explicit URL/popstate override, else per-stream saved view, else defaultView)
  const effectiveViewMode: ViewMode = useMemo(() => {
    if (urlViewOverride) return urlViewOverride;
    if (activeStream.type === 'feed') {
      const sub = sidebar.subscriptions.find((s) => s.feedId === activeStream.id);
      if (sub?.viewMode) return sub.viewMode;
    } else if (activeStream.type === 'folder') {
      const folder = sidebar.folders.find((f) => f.id === activeStream.id);
      if (folder?.viewMode) return folder.viewMode;
    } else if (activeStream.type === 'tag') {
      const tag = sidebar.tags.find((t) => t.id === activeStream.id);
      if (tag?.viewMode) return tag.viewMode;
    } else if (activeStream.type === 'saved_search') {
      const ss = sidebar.savedSearches.find((s) => s.id === activeStream.id);
      if (ss?.viewMode) return ss.viewMode;
    }
    return preferences.defaultView;
  }, [urlViewOverride, activeStream, sidebar, preferences.defaultView]);

  const effectiveViewModeRef = useRef<ViewMode>(effectiveViewMode);
  effectiveViewModeRef.current = effectiveViewMode;
  const isMobileRef = useRef<boolean>(isMobile);
  isMobileRef.current = isMobile;
  const articlesRef = useRef<Article[]>(articles);
  articlesRef.current = articles;

  // Hydrate an articleId from URL or popstate against a loaded article list (fetching single article if needed)
  const hydrateArticleFromUrl = useCallback(
    async (
      targetId: string | null,
      list: Article[],
      viewMode: ViewMode,
      stream: StreamTarget,
      mobile: boolean
    ) => {
      if (!targetId) {
        setExpandedArticleId(null);
        setOverlayOpen(false);
        if (viewMode === 'column' && !mobile && list.length > 0) {
          setSelectedIndex((curr) => (curr >= 0 && curr < list.length ? curr : 0));
        } else {
          setSelectedIndex(-1);
        }
        pendingArticleIdRef.current = null;
        return;
      }

      const openTarget = (idx: number, id: string) => {
        setSelectedIndex(idx);
        if (
          stream.type === 'dashboard' ||
          viewMode === 'card' ||
          viewMode === 'magazine' ||
          (mobile && viewMode === 'column')
        ) {
          setExpandedArticleId(null);
          setOverlayOpen(true);
        } else if (viewMode === 'list') {
          setOverlayOpen(false);
          setExpandedArticleId(id);
        } else {
          setExpandedArticleId(null);
          setOverlayOpen(false);
        }
      };

      const existingIdx = list.findIndex((a) => a.id === targetId);
      if (existingIdx !== -1) {
        openTarget(existingIdx, targetId);
        pendingArticleIdRef.current = null;
        return;
      }

      // Article may already be marked read (excluded from unread list) — fetch directly by ID
      try {
        const res = await api.getArticleById(targetId);
        if (res.article) {
          setArticles((prev) => {
            if (prev.some((a) => a.id === res.article.id)) return prev;
            return [res.article, ...prev];
          });
          openTarget(0, res.article.id);
        }
      } catch {
        setExpandedArticleId(null);
        setOverlayOpen(false);
      } finally {
        pendingArticleIdRef.current = null;
      }
    },
    []
  );

  // Stream title & unread count
  const { streamTitle, streamUnread } = useMemo(() => {
    switch (activeStream.type) {
      case 'dashboard':
        return { streamTitle: 'Dashboard', streamUnread: sidebar.counts.allUnread };
      case 'all':
        return { streamTitle: 'All Articles', streamUnread: sidebar.counts.allUnread };
      case 'starred':
        return { streamTitle: 'Starred', streamUnread: sidebar.counts.starred };
      case 'read_later':
        return { streamTitle: 'Read Later', streamUnread: sidebar.counts.readLater };
      case 'folder': {
        const f = sidebar.folders.find((x) => x.id === activeStream.id);
        return { streamTitle: f?.name || 'Folder', streamUnread: f?.unreadCount };
      }
      case 'feed': {
        const s = sidebar.subscriptions.find((x) => x.feedId === activeStream.id);
        return { streamTitle: s?.title || 'Feed', streamUnread: s?.unreadCount };
      }
      case 'tag': {
        const t = sidebar.tags.find((x) => x.id === activeStream.id);
        return { streamTitle: t ? `# ${t.name}` : 'Tag', streamUnread: t?.articleCount };
      }
      case 'saved_search': {
        const ss = sidebar.savedSearches.find((x) => x.id === activeStream.id);
        return { streamTitle: ss ? ss.name : 'Smart Stream', streamUnread: ss?.unreadCount };
      }
    }
  }, [activeStream, sidebar]);

  // Load articles for active stream
  const loadArticles = useCallback(
    async (cursor: string | null = null, append = false) => {
      if (!user) return;
      if (append) setLoadingMore(true);
      else setLoadingArticles(true);
      try {
        const res = await api.getArticles({
          stream: activeStream,
          filter:
            activeStream.type === 'starred' || activeStream.type === 'read_later'
              ? 'all'
              : preferences.filterMode,
          sort: preferences.sortOrder,
          q: searchQuery || undefined,
          limit: 50,
          cursor: append ? cursor : undefined,
        });
        if (append) {
          setArticles((prev) => {
            const seen = new Set(prev.map((a) => a.id));
            return [...prev, ...res.articles.filter((a) => !seen.has(a.id))];
          });
        } else {
          setArticles(res.articles);
          const pendingId = pendingArticleIdRef.current;
          if (pendingId) {
            await hydrateArticleFromUrl(
              pendingId,
              res.articles,
              effectiveViewModeRef.current,
              activeStream,
              isMobileRef.current
            );
          } else {
            const viewMode = effectiveViewModeRef.current;
            setSelectedIndex(
              res.articles.length > 0 && viewMode === 'column' && !isMobileRef.current ? 0 : -1
            );
            setExpandedArticleId(null);
            setOverlayOpen(false);
            if (mainScrollRef.current) mainScrollRef.current.scrollTop = 0;
          }
        }
        setHasMore(res.hasMore);
        setNextCursor(res.nextCursor);
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Failed to load articles');
        pendingArticleIdRef.current = null;
      } finally {
        setLoadingArticles(false);
        setLoadingMore(false);
      }
    },
    [user, activeStream, preferences.filterMode, preferences.sortOrder, searchQuery, hydrateArticleFromUrl, pushToast]
  );

  useEffect(() => {
    void loadArticles(null, false);
  }, [loadArticles]);

  // Browser Back / Forward (popstate) handler
  const activeStreamRef = useRef(activeStream);
  activeStreamRef.current = activeStream;
  const preferencesRef = useRef(preferences);
  preferencesRef.current = preferences;
  const searchQueryRef = useRef(searchQuery);
  searchQueryRef.current = searchQuery;

  const openPricingPage = useCallback(() => {
    setMobileSidebarOpen(false);
    setShowAdmin(false);
    setShowMarketingHome(false);
    setShowPricing(true);
    if (!isPricingPath(window.location.pathname)) {
      window.history.pushState(null, '', '/pricing');
    }
    window.scrollTo({ top: 0 });
  }, []);

  const openAdminPage = useCallback(() => {
    setMobileSidebarOpen(false);
    setShowPricing(false);
    setShowMarketingHome(false);
    setShowAdmin(true);
    if (!isAdminPath(window.location.pathname)) {
      window.history.pushState(null, '', '/admin');
    }
    window.scrollTo({ top: 0 });
  }, []);

  const openHomePage = useCallback((loggedIn = false) => {
    setShowPricing(false);
    setShowAdmin(false);
    setShowAuthScreen(false);
    setShowMarketingHome(loggedIn);
    const targetPath = loggedIn ? '/home' : '/';
    if (window.location.pathname !== targetPath) {
      window.history.pushState(null, '', targetPath);
    }
    window.scrollTo({ top: 0 });
  }, []);

  const openAuthPage = useCallback((mode: 'login' | 'register') => {
    setAuthInitialMode(mode);
    setShowPricing(false);
    setShowAdmin(false);
    setShowMarketingHome(false);
    setShowAuthScreen(true);
    const targetPath = mode === 'register' ? '/signup' : '/login';
    if (window.location.pathname !== targetPath) {
      window.history.pushState(null, '', targetPath);
    }
    window.scrollTo({ top: 0 });
  }, []);

  const closeStandaloneToReader = useCallback(() => {
    setShowPricing(false);
    setShowAdmin(false);
    setShowMarketingHome(false);
    setShowAuthScreen(false);
    const readerUrl = buildReaderUrl({
      stream: activeStreamRef.current,
      articleId: null,
      view: effectiveViewModeRef.current,
      filter: preferencesRef.current.filterMode,
      sort: preferencesRef.current.sortOrder,
      q: searchQueryRef.current,
    });
    if (
      isPricingPath(window.location.pathname) ||
      isAdminPath(window.location.pathname) ||
      isHomePath(window.location.pathname) ||
      getAuthPathMode(window.location.pathname) !== null
    ) {
      window.history.pushState(null, '', readerUrl);
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const path = window.location.pathname;
      const cleanPath = path.replace(/\/+$/, '') || '/';
      if (isPricingPath(path)) {
        setShowAdmin(false);
        setShowMarketingHome(false);
        setShowPricing(true);
        setMobileSidebarOpen(false);
        return;
      }
      if (isAdminPath(path)) {
        setShowPricing(false);
        setShowMarketingHome(false);
        setShowAdmin(true);
        setMobileSidebarOpen(false);
        return;
      }
      if (cleanPath === '/home') {
        setShowPricing(false);
        setShowAdmin(false);
        setShowAuthScreen(false);
        setShowMarketingHome(true);
        setMobileSidebarOpen(false);
        return;
      }

      setShowPricing(false);
      setShowAdmin(false);
      setShowMarketingHome(false);

      if (!user) {
        const authMode = getAuthPathMode(path);
        if (authMode) {
          setAuthInitialMode(authMode);
          setShowAuthScreen(true);
        } else if (isHomePath(path)) {
          setShowAuthScreen(false);
        } else {
          setAuthInitialMode('login');
          setShowAuthScreen(true);
        }
        return;
      }

      const parsed = parseReaderUrl(window.location.pathname, window.location.search);
      isApplyingPopstateRef.current = true;
      setMobileSidebarOpen(false);
      setUrlViewOverride(parsed.view);

      const nextFilter = parsed.filter ?? preferencesRef.current.filterMode;
      const nextSort = parsed.sort ?? preferencesRef.current.sortOrder;
      const nextView = parsed.view ?? effectiveViewModeRef.current;

      const sameStream = streamKey(parsed.stream) === streamKey(activeStreamRef.current);
      const sameQuery =
        sameStream &&
        nextFilter === preferencesRef.current.filterMode &&
        nextSort === preferencesRef.current.sortOrder &&
        parsed.q === searchQueryRef.current;

      if (nextFilter !== preferencesRef.current.filterMode || nextSort !== preferencesRef.current.sortOrder) {
        setPreferences((prev) => ({ ...prev, filterMode: nextFilter, sortOrder: nextSort }));
      }
      if (parsed.q !== searchQueryRef.current) {
        setSearchQuery(parsed.q);
        prevSyncedSearchRef.current = parsed.q;
      }

      if (sameQuery) {
        void hydrateArticleFromUrl(
          parsed.articleId,
          articlesRef.current,
          nextView,
          parsed.stream,
          isMobileRef.current
        );
      } else {
        pendingArticleIdRef.current = parsed.articleId;
        setActiveStream(parsed.stream);
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [user, hydrateArticleFromUrl]);

  // Preference updater
  const updatePrefs = useCallback((patch: Partial<UserPreferences>) => {
    setPreferences((prev) => ({ ...prev, ...patch }));
    void api.updatePreferences(patch).catch(() => {});
  }, []);

  // Per-stream view mode switcher
  const handleChangeViewMode = useCallback(
    async (mode: ViewMode) => {
      setUrlViewOverride(null);
      if (activeStream.type === 'dashboard') {
        setActiveStream({ type: 'all' });
      }
      pushToast(`View: ${VIEW_LABELS[mode].label} (${VIEW_LABELS[mode].key})`);

      // Preserve currently opened article across layout switches cleanly
      const currentOpenId =
        expandedArticleId ?? (overlayOpen && selectedIndex >= 0 ? articles[selectedIndex]?.id ?? null : null);

      if (mode === 'list') {
        setOverlayOpen(false);
        setExpandedArticleId(currentOpenId);
      } else if (mode === 'card' || mode === 'magazine' || (isMobile && mode === 'column')) {
        setExpandedArticleId(null);
        setOverlayOpen(Boolean(currentOpenId));
      } else {
        setExpandedArticleId(null);
        setOverlayOpen(false);
        if (mode === 'column' && selectedIndex < 0 && articles.length > 0) {
          setSelectedIndex(0);
        }
      }

      if (activeStream.type === 'feed') {
        const sub = sidebar.subscriptions.find((s) => s.feedId === activeStream.id);
        if (sub) {
          setSidebar((prev) => ({
            ...prev,
            subscriptions: prev.subscriptions.map((s) =>
              s.id === sub.id ? { ...s, viewMode: mode } : s
            ),
          }));
          await api.updateSubscription(sub.id, { viewMode: mode }).catch(() => {});
          return;
        }
      } else if (activeStream.type === 'folder') {
        setSidebar((prev) => ({
          ...prev,
          folders: prev.folders.map((f) => (f.id === activeStream.id ? { ...f, viewMode: mode } : f)),
        }));
        await api.updateFolder(activeStream.id, { viewMode: mode }).catch(() => {});
        return;
      } else if (activeStream.type === 'tag') {
        setSidebar((prev) => ({
          ...prev,
          tags: prev.tags.map((t) => (t.id === activeStream.id ? { ...t, viewMode: mode } : t)),
        }));
        await api.updateTag(activeStream.id, { viewMode: mode }).catch(() => {});
        return;
      } else if (activeStream.type === 'saved_search') {
        setSidebar((prev) => ({
          ...prev,
          savedSearches: prev.savedSearches.map((s) =>
            s.id === activeStream.id ? { ...s, viewMode: mode } : s
          ),
        }));
        await api.updateSavedSearch(activeStream.id, { viewMode: mode }).catch(() => {});
        return;
      }

      updatePrefs({ defaultView: mode });
    },
    [activeStream, sidebar, expandedArticleId, overlayOpen, selectedIndex, articles, isMobile, pushToast, updatePrefs]
  );

  // Optimistic read/unread
  const adjustUnreadCounts = useCallback((article: Article, delta: number) => {
    setSidebar((prev) => ({
      ...prev,
      counts: {
        ...prev.counts,
        allUnread: Math.max(0, prev.counts.allUnread + delta),
      },
      subscriptions: prev.subscriptions.map((s) =>
        s.feedId === article.feedId ? { ...s, unreadCount: Math.max(0, s.unreadCount + delta) } : s
      ),
      folders: prev.folders.map((f) =>
        f.id === article.folderId ? { ...f, unreadCount: Math.max(0, f.unreadCount + delta) } : f
      ),
    }));
  }, []);

  const setArticleReadState = useCallback(
    async (article: Article, nextRead: boolean, silent = false) => {
      if (article.isRead === nextRead) return;
      if (!nextRead && !canMarkArticleUnread(article)) {
        if (!silent) pushToast('Articles 30 days or older cannot be marked unread');
        return;
      }
      setArticles((prev) => prev.map((a) => (a.id === article.id ? { ...a, isRead: nextRead } : a)));
      adjustUnreadCounts(article, nextRead ? -1 : 1);
      if (!silent) pushToast(nextRead ? 'Marked read' : 'Marked unread');
      try {
        await api.setArticleRead(article.id, nextRead);
      } catch (err) {
        // Revert on error
        setArticles((prev) =>
          prev.map((a) => (a.id === article.id ? { ...a, isRead: !nextRead } : a))
        );
        adjustUnreadCounts(article, nextRead ? 1 : -1);
        if (!silent && err instanceof Error) pushToast(err.message);
      }
    },
    [adjustUnreadCounts, pushToast]
  );

  const toggleStar = useCallback(
    async (article: Article) => {
      const nextStar = !article.isStarred;
      setArticles((prev) =>
        prev.map((a) => (a.id === article.id ? { ...a, isStarred: nextStar } : a))
      );
      setSidebar((prev) => ({
        ...prev,
        counts: {
          ...prev.counts,
          starred: Math.max(0, prev.counts.starred + (nextStar ? 1 : -1)),
        },
      }));
      pushToast(nextStar ? 'Starred' : 'Removed star');
      if (nextStar) telemetryRef.current.trackStar(article.id, article.feedId);
      try {
        await api.setArticleStarred(article.id, nextStar);
      } catch {
        setArticles((prev) =>
          prev.map((a) => (a.id === article.id ? { ...a, isStarred: !nextStar } : a))
        );
      }
    },
    [pushToast]
  );

  const toggleReadLater = useCallback(
    async (article: Article) => {
      const nextReadLater = !article.isReadLater;
      setArticles((prev) =>
        prev.map((a) => (a.id === article.id ? { ...a, isReadLater: nextReadLater } : a))
      );
      setSidebar((prev) => ({
        ...prev,
        counts: {
          ...prev.counts,
          readLater: Math.max(0, prev.counts.readLater + (nextReadLater ? 1 : -1)),
        },
      }));
      pushToast(nextReadLater ? 'Saved to Read Later' : 'Removed from Read Later');
      if (nextReadLater) telemetryRef.current.trackReadLater(article.id, article.feedId);
      try {
        await api.setArticleReadLater(article.id, nextReadLater);
      } catch {
        setArticles((prev) =>
          prev.map((a) => (a.id === article.id ? { ...a, isReadLater: !nextReadLater } : a))
        );
        setSidebar((prev) => ({
          ...prev,
          counts: {
            ...prev.counts,
            readLater: Math.max(0, prev.counts.readLater + (nextReadLater ? -1 : 1)),
          },
        }));
      }
    },
    [pushToast]
  );

  const autoExtractAttemptedRef = useRef<Set<string>>(new Set());

  const autoExtractFeedIds = useMemo(
    () => new Set(sidebar.subscriptions.filter((s) => s.alwaysExtract).map((s) => s.feedId)),
    [sidebar.subscriptions]
  );

  const activeFeedSubscription = useMemo(
    () =>
      activeStream.type === 'feed'
        ? sidebar.subscriptions.find((s) => s.feedId === activeStream.id) ?? null
        : null,
    [activeStream, sidebar.subscriptions]
  );

  const ensureExtracted = useCallback(
    async (article: Article, silent = true) => {
      if (extractedIds.has(article.id)) return;
      if (article.fullContentHtml) {
        setExtractedIds((prev) => new Set(prev).add(article.id));
        return;
      }
      if (autoExtractAttemptedRef.current.has(article.id)) return;
      autoExtractAttemptedRef.current.add(article.id);
      setExtractingId(article.id);
      try {
        const res = await api.extractArticle(article.id);
        setArticles((prev) =>
          prev.map((a) => (a.id === article.id ? { ...a, fullContentHtml: res.fullContentHtml } : a))
        );
        setExtractedIds((prev) => new Set(prev).add(article.id));
      } catch (err) {
        if (!silent) {
          pushToast(err instanceof Error ? err.message : 'Could not extract full article');
        }
      } finally {
        setExtractingId((curr) => (curr === article.id ? null : curr));
      }
    },
    [extractedIds, pushToast]
  );

  const toggleFeedAlwaysExtract = useCallback(
    async (feedId: string) => {
      const sub = sidebar.subscriptions.find((s) => s.feedId === feedId);
      if (!sub) return;
      const next = !sub.alwaysExtract;
      setSidebar((prev) => ({
        ...prev,
        subscriptions: prev.subscriptions.map((s) =>
          s.id === sub.id ? { ...s, alwaysExtract: next } : s
        ),
      }));
      pushToast(
        next ? `Auto full text enabled for "${sub.title}"` : `Auto full text disabled for "${sub.title}"`
      );
      try {
        const res = await api.updateSubscription(sub.id, { alwaysExtract: next });
        setSidebar(res.sidebar);
        if (next) {
          const openArt = articlesRef.current.find(
            (a) => a.feedId === feedId && (a.id === expandedArticleId || (overlayOpen && articlesRef.current[selectedIndex]?.id === a.id) || (effectiveViewModeRef.current === 'column' && articlesRef.current[selectedIndex]?.id === a.id))
          );
          if (openArt) {
            autoExtractAttemptedRef.current.delete(openArt.id);
            void ensureExtracted(openArt, false);
          }
        }
      } catch {
        void refreshSidebar();
      }
    },
    [sidebar.subscriptions, expandedArticleId, overlayOpen, selectedIndex, ensureExtracted, pushToast, refreshSidebar]
  );

  const toggleExtract = useCallback(
    async (article: Article) => {
      if (extractedIds.has(article.id)) {
        setExtractedIds((prev) => {
          const next = new Set(prev);
          next.delete(article.id);
          return next;
        });
        pushToast('Switched to RSS content');
        return;
      }

      if (article.fullContentHtml) {
        setExtractedIds((prev) => new Set(prev).add(article.id));
        telemetryRef.current.trackExtract(article.id, article.feedId);
        pushToast('Showing full article');
        return;
      }

      setExtractingId(article.id);
      try {
        const res = await api.extractArticle(article.id);
        setArticles((prev) =>
          prev.map((a) => (a.id === article.id ? { ...a, fullContentHtml: res.fullContentHtml } : a))
        );
        setExtractedIds((prev) => new Set(prev).add(article.id));
        telemetryRef.current.trackExtract(article.id, article.feedId);
        pushToast('Full article loaded');
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Could not extract full article');
      } finally {
        setExtractingId(null);
      }
    },
    [extractedIds, pushToast]
  );

  // Open / select article helper
  const selectArticleAt = useCallback(
    (index: number, open: boolean) => {
      if (index < 0 || index >= articles.length) return;
      const article = articles[index];
      setSelectedIndex(index);
      if (open) {
        if (
          activeStream.type === 'dashboard' ||
          effectiveViewMode === 'card' ||
          effectiveViewMode === 'magazine' ||
          (isMobile && effectiveViewMode === 'column')
        ) {
          setOverlayOpen(true);
        } else if (effectiveViewMode === 'list') {
          setExpandedArticleId(article.id);
        }
        if (preferences.markReadOnOpen && !article.isRead) {
          void setArticleReadState(article, true, true);
        }
      }
    },
    [articles, effectiveViewMode, activeStream.type, isMobile, preferences.markReadOnOpen, setArticleReadState]
  );

  const toggleExpandAt = useCallback(
    (index: number) => {
      const article = articles[index];
      if (!article) return;
      setSelectedIndex(index);
      if (expandedArticleId === article.id) {
        setExpandedArticleId(null);
      } else {
        setExpandedArticleId(article.id);
        if (preferences.markReadOnOpen && !article.isRead) {
          void setArticleReadState(article, true, true);
        }
      }
    },
    [articles, expandedArticleId, preferences.markReadOnOpen, setArticleReadState]
  );

  const handleUndoMarkAllRead = useCallback(
    async (undoPayload: MarkAllReadUndoPayload) => {
      if (undoingMarkAll) return;
      setUndoingMarkAll(true);
      setLastMarkAllUndo(null);
      try {
        await api.undoMarkAllRead(undoPayload);
        await Promise.all([refreshSidebar(), loadArticles(null, false)]);
        pushToast('Restored unread articles');
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Could not undo mark all read');
      } finally {
        setUndoingMarkAll(false);
      }
    },
    [undoingMarkAll, refreshSidebar, loadArticles, pushToast]
  );

  const handleMarkBatchDirection = useCallback(
    async (index: number, direction: 'above' | 'below') => {
      if (index < 0 || index >= articles.length) return;
      const slice = direction === 'above' ? articles.slice(0, index + 1) : articles.slice(index);
      const unreadTargets = slice.filter((a) => !a.isRead);
      if (unreadTargets.length === 0) {
        pushToast(`Nothing unread ${direction}`);
        return;
      }
      const ids = unreadTargets.map((a) => a.id);
      const idSet = new Set(ids);
      setArticles((prev) => prev.map((a) => (idSet.has(a.id) ? { ...a, isRead: true } : a)));
      await api.markBatchRead(ids, true);
      void refreshSidebar();
      pushToast(`Marked ${unreadTargets.length} ${direction} as read`, {
        durationMs: 10_000,
        action: {
          label: 'Undo',
          onClick: () => {
            void handleUndoMarkAllRead({ kind: 'articles', restoreUnreadIds: ids });
          },
        },
      });
    },
    [articles, pushToast, refreshSidebar, handleUndoMarkAllRead]
  );

  const executeMarkAllRead = useCallback(
    async (targetStream: StreamTarget, targetTitle: string) => {
      if (targetStream.type === 'dashboard') return;
      const isActiveStream = streamKey(targetStream) === streamKey(activeStream);
      if (isActiveStream) {
        setArticles((prev) => prev.map((a) => ({ ...a, isRead: true })));
      }
      try {
        const res = await api.markAllRead(targetStream);
        if (isActiveStream) {
          await refreshSidebar();
          if (
            preferences.filterMode === 'unread' &&
            targetStream.type !== 'starred' &&
            targetStream.type !== 'read_later'
          ) {
            setArticles([]);
            setSelectedIndex(-1);
            setExpandedArticleId(null);
            setOverlayOpen(false);
          }
        } else {
          await Promise.all([refreshSidebar(), loadArticles(null, false)]);
        }
        const undoPayload = res.undo;
        if (undoPayload) {
          setLastMarkAllUndo({
            streamKey: streamKey(targetStream),
            title: targetTitle,
            undo: undoPayload,
          });
          pushToast(`Marked all read in ${targetTitle}`, {
            durationMs: 10_000,
            action: {
              label: 'Undo',
              onClick: () => {
                void handleUndoMarkAllRead(undoPayload);
              },
            },
          });
        } else {
          pushToast(`Marked all read in ${targetTitle}`);
        }
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Failed to mark all as read');
        await Promise.all([refreshSidebar(), loadArticles(null, false)]);
      }
    },
    [activeStream, preferences.filterMode, refreshSidebar, pushToast, handleUndoMarkAllRead, loadArticles]
  );

  const getStreamUnreadEstimate = useCallback(
    (target: StreamTarget): { count: number; approximate: boolean } => {
      if (target.type === 'all') {
        return { count: sidebar.counts.allUnread, approximate: false };
      }
      if (target.type === 'folder') {
        const folder = sidebar.folders.find((f) => f.id === target.id);
        return { count: folder?.unreadCount ?? 0, approximate: false };
      }
      if (target.type === 'feed') {
        const sub = sidebar.subscriptions.find((s) => s.feedId === target.id);
        return { count: sub?.unreadCount ?? 0, approximate: false };
      }
      if (target.type === 'saved_search') {
        const ss = sidebar.savedSearches.find((s) => s.id === target.id);
        return { count: ss?.unreadCount ?? 0, approximate: false };
      }
      const loadedUnread = articles.filter((a) => !a.isRead).length;
      return { count: loadedUnread, approximate: hasMore };
    },
    [sidebar, articles, hasMore]
  );

  const handleMarkAllRead = useCallback(
    async (overrideStream?: StreamTarget, overrideTitle?: string) => {
      const targetStream = overrideStream ?? activeStream;
      const targetTitle = overrideTitle ?? streamTitle;
      if (targetStream.type === 'dashboard') return;
      const { count, approximate } = getStreamUnreadEstimate(targetStream);
      if (count === 0 && !approximate) {
        pushToast('Already all caught up');
        return;
      }
      if (count > 20 || (approximate && count >= 20)) {
        setPendingMarkAllConfirm({
          stream: targetStream,
          title: targetTitle,
          count,
          approximate,
        });
        return;
      }
      await executeMarkAllRead(targetStream, targetTitle);
    },
    [activeStream, streamTitle, getStreamUnreadEstimate, pushToast, executeMarkAllRead]
  );

  const syncingUnfetchedRef = useRef(false);

  const syncUnfetchedFeeds = useCallback(async () => {
    if (syncingUnfetchedRef.current) return;
    syncingUnfetchedRef.current = true;
    setRefreshing(true);
    let totalFetched = 0;
    let totalNew = 0;
    let totalErrors = 0;
    try {
      for (let round = 0; round < 60; round++) {
        const res = await api.refreshAll({ onlyUnfetched: true, batchSize: 15 });
        setSidebar(res.sidebar);
        totalFetched += res.refreshedCount;
        totalNew += res.totalNew;
        totalErrors += res.errors.length;

        if (res.refreshedFeedIds.length === 0 || res.remainingUnfetched === 0) {
          break;
        }
        pushToast(
          `Syncing feeds… ${totalFetched} done, ${res.remainingUnfetched} left (${totalNew} new)`
        );
      }
      if (totalFetched > 0) {
        pushToast(
          `Synced ${totalFetched} feeds · ${totalNew} articles${
            totalErrors > 0 ? ` (${totalErrors} failed)` : ''
          }`
        );
        await loadArticles(null, false);
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Background feed sync failed');
    } finally {
      syncingUnfetchedRef.current = false;
      setRefreshing(false);
    }
  }, [loadArticles, pushToast]);

  const handleRefresh = useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      if (activeStream.type === 'feed') {
        const res = await api.refreshFeed(activeStream.id);
        setSidebar(res.sidebar);
        if (res.result.error) {
          pushToast(`Feed error: ${res.result.error}`);
        } else if (res.result.newArticlesCount > 0) {
          pushToast(
            `${res.result.newArticlesCount} new article${res.result.newArticlesCount === 1 ? '' : 's'}`
          );
        } else if (res.result.skippedFresh) {
          const minsAgo =
            typeof res.result.lastFetchedAt === 'number'
              ? Math.max(0, Math.round((Date.now() - res.result.lastFetchedAt) / 60_000))
              : null;
          pushToast(
            minsAgo === null
              ? 'Feed is up to date'
              : minsAgo < 1
              ? 'Up to date (checked just now)'
              : `Up to date (checked ${minsAgo}m ago)`
          );
        } else {
          pushToast('Feed is up to date');
        }
      } else {
        const folderId = activeStream.type === 'folder' ? activeStream.id : null;
        const doneIds: string[] = [];
        let totalRefreshed = 0;
        let totalNew = 0;
        let totalErrors = 0;

        for (let round = 0; round < 60; round++) {
          const res = await api.refreshAll({
            folderId,
            batchSize: 15,
            excludeIds: doneIds,
          });
          setSidebar(res.sidebar);
          doneIds.push(...res.refreshedFeedIds);
          totalRefreshed += res.refreshedCount;
          totalNew += res.totalNew;
          totalErrors += res.errors.length;

          if (res.refreshedFeedIds.length === 0 || res.remainingInScope === 0) {
            break;
          }
          pushToast(
            `Refreshing… ${doneIds.length} done, ${res.remainingInScope} left`
          );
        }

        if (totalRefreshed === 0 && totalNew === 0 && totalErrors === 0) {
          pushToast('All feeds are up to date');
        } else {
          pushToast(
            totalNew > 0
              ? `Refreshed ${totalRefreshed} feeds · ${totalNew} new${totalErrors > 0 ? ` (${totalErrors} failed)` : ''}`
              : `Refreshed ${totalRefreshed} feeds · up to date${totalErrors > 0 ? ` (${totalErrors} failed)` : ''}`
          );
        }
      }
      await loadArticles(null, false);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Refresh failed');
    } finally {
      setRefreshing(false);
    }
  }, [refreshing, activeStream, loadArticles, pushToast]);

  // Re-sync account preferences & sidebar across devices when tab becomes visible
  useEffect(() => {
    if (!user) return;
    let lastSyncedAt = Date.now();
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastSyncedAt < 10_000) return;
      lastSyncedAt = Date.now();
      void Promise.all([api.me(), api.getSidebar()])
        .then(([meRes, snap]) => {
          if (meRes.user) {
            setPreferences(meRes.user.preferences);
          }
          setSidebar(snap);
        })
        .catch(() => {});
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [user]);

  // Auto-sync any unfetched feeds (e.g. remaining feeds after a large OPML import)
  useEffect(() => {
    if (!user || !sidebarLoaded) return;
    const unfetchedCount = sidebar.subscriptions.filter((s) => s.lastFetchedAt === null).length;
    if (unfetchedCount > 0 && !syncingUnfetchedRef.current) {
      void syncUnfetchedFeeds();
    }
  }, [user, sidebarLoaded, sidebar.subscriptions, syncUnfetchedFeeds]);

  const handleLoadStarterPack = useCallback(async () => {
    setLoadingStarter(true);
    try {
      const res = await api.subscribeStarterPack();
      setSidebar(res.sidebar);
      const okCount = res.results.filter((r) => r.ok).length;
      pushToast(`Subscribed to ${okCount} starter feeds`);
      setActiveStream({ type: 'all' });
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to load starter pack');
    } finally {
      setLoadingStarter(false);
    }
  }, [pushToast]);

  // Sidebar navigation items for Shift+j / Shift+k / Shift+n / Shift+p / Shift+o / Shift+x
  const sidebarNavItems = useMemo(
    () =>
      buildSidebarNavItems(
        sidebar,
        preferences.sidebarFilterMode,
        activeStream,
        preferences.sidebarSortMode
      ),
    [sidebar, preferences.sidebarFilterMode, preferences.sidebarSortMode, activeStream]
  );

  const jumpToNextUnreadFeed = useCallback(() => {
    const unreadSubs = sidebar.subscriptions.filter((s) => s.unreadCount > 0);
    if (unreadSubs.length === 0) {
      pushToast('No more unread feeds');
      return;
    }
    const currentFeedId = activeStream.type === 'feed' ? activeStream.id : null;
    const currentIdx = unreadSubs.findIndex((s) => s.feedId === currentFeedId);
    const nextSub = unreadSubs[(currentIdx + 1) % unreadSubs.length];
    if (nextSub) {
      setActiveStream({ type: 'feed', id: nextSub.feedId });
      pushToast(`Next unread: ${nextSub.title}`);
    }
  }, [sidebar.subscriptions, activeStream, pushToast]);

  // Selected article helper
  const selectedArticle = selectedIndex >= 0 ? articles[selectedIndex] ?? null : null;
  const tagPopoverArticle = tagPopoverArticleId
    ? articles.find((a) => a.id === tagPopoverArticleId) ?? null
    : null;

  // Which article ID is actively open (reflected in the URL as /article/<id>)
  const openArticleId: string | null = useMemo(() => {
    if (activeStream.type === 'dashboard') {
      return overlayOpen && selectedArticle ? selectedArticle.id : null;
    }
    if (effectiveViewMode === 'list') {
      return expandedArticleId;
    }
    if (
      effectiveViewMode === 'card' ||
      effectiveViewMode === 'magazine' ||
      (isMobile && effectiveViewMode === 'column')
    ) {
      return overlayOpen && selectedArticle ? selectedArticle.id : null;
    }
    // Desktop Column or Expanded view: active selected article
    return selectedArticle ? selectedArticle.id : null;
  }, [activeStream.type, effectiveViewMode, expandedArticleId, overlayOpen, selectedArticle, isMobile]);

  // Auto-extract opened article when its feed has "Always extract" enabled
  useEffect(() => {
    if (!openArticleId) return;
    const art = articles.find((a) => a.id === openArticleId);
    if (!art || !autoExtractFeedIds.has(art.feedId)) return;
    void ensureExtracted(art, true);
  }, [openArticleId, articles, autoExtractFeedIds, ensureExtracted]);

  // Active reading target for click & dwell-time telemetry (writes to ANALYTICS_DB)
  const activeReadingTarget: ActiveReadingTarget | null = useMemo(() => {
    if (!user || showPricing || showAdmin || showMarketingHome || !openArticleId) return null;
    const art = articles.find((a) => a.id === openArticleId);
    if (!art) return null;
    const surface: TelemetrySurface = overlayOpen
      ? 'modal'
      : activeStream.type === 'dashboard'
        ? 'dashboard'
        : effectiveViewMode;
    return { articleId: art.id, feedId: art.feedId, surface };
  }, [user, showPricing, showAdmin, openArticleId, articles, overlayOpen, activeStream.type, effectiveViewMode]);

  const telemetry = useReadingTelemetry(Boolean(user), activeReadingTarget);
  const telemetryRef = useRef(telemetry);
  telemetryRef.current = telemetry;

  // Sync reader state -> browser URL (pushState on navigation, replaceState on initial normalization & search typing)
  useEffect(() => {
    if (showPricing || showAdmin || showMarketingHome) return;
    if (!user || !sidebarLoaded || loadingArticles) return;
    if (pendingArticleIdRef.current !== null) return;
    if (isApplyingPopstateRef.current) {
      isApplyingPopstateRef.current = false;
      return;
    }

    const nextUrl = buildReaderUrl({
      stream: activeStream,
      articleId: openArticleId,
      view: effectiveViewMode,
      filter: preferences.filterMode,
      sort: preferences.sortOrder,
      q: searchQuery,
    });
    const currentUrl = window.location.pathname + window.location.search;

    if (nextUrl !== currentUrl) {
      prevSyncedSearchRef.current = searchQuery;

      if (!hasNormalizedUrlRef.current) {
        window.history.replaceState(null, '', nextUrl);
      } else {
        window.history.pushState(null, '', nextUrl);
      }
    }
    hasNormalizedUrlRef.current = true;
  }, [
    showPricing,
    showAdmin,
    showMarketingHome,
    user,
    sidebarLoaded,
    loadingArticles,
    activeStream,
    openArticleId,
    effectiveViewMode,
    preferences.filterMode,
    preferences.sortOrder,
    searchQuery,
  ]);

  // Keep document <title> in sync with active article & stream
  useEffect(() => {
    if (showAdmin) {
      document.title = 'Admin · Wellspring';
      return;
    }
    if (showPricing) {
      document.title = 'Pricing · Wellspring Reader';
      return;
    }
    if (showMarketingHome) {
      document.title = 'Wellspring Reader — Calm, fast RSS for the open web';
      return;
    }
    if (!user) {
      document.title = showAuthScreen
        ? `${authInitialMode === 'register' ? 'Create account' : 'Sign in'} · Wellspring Reader`
        : 'Wellspring Reader — Calm, fast RSS for the open web';
      return;
    }
    const openArticle = openArticleId ? articles.find((a) => a.id === openArticleId) : null;
    if (openArticle) {
      document.title = `${openArticle.title} · Wellspring`;
    } else {
      document.title = `${streamTitle} · Wellspring`;
    }
  }, [showAdmin, showPricing, showMarketingHome, showAuthScreen, authInitialMode, user, openArticleId, articles, streamTitle]);

  const hasBlockingModal = Boolean(
    quickAccessScope ||
      showShortcuts ||
      showAddFeed ||
      showRules ||
      showPreferences ||
      tagPopoverArticleId ||
      pendingMarkAllConfirm
  );

  const handleMarkScrollRead = useCallback(
    (articleIds: string[]) => {
      if (articleIds.length === 0) return;
      const idSet = new Set(articleIds);
      const targets = articlesRef.current.filter((a) => idSet.has(a.id) && !a.isRead);
      if (targets.length === 0) return;

      const targetIds = new Set(targets.map((a) => a.id));
      setArticles((prev) =>
        prev.map((a) => (targetIds.has(a.id) ? { ...a, isRead: true } : a))
      );
      setSidebar((prev) => {
        const feedDelta = new Map<string, number>();
        const folderDelta = new Map<string, number>();
        for (const t of targets) {
          feedDelta.set(t.feedId, (feedDelta.get(t.feedId) ?? 0) + 1);
          if (t.folderId) folderDelta.set(t.folderId, (folderDelta.get(t.folderId) ?? 0) + 1);
        }
        return {
          ...prev,
          counts: {
            ...prev.counts,
            allUnread: Math.max(0, prev.counts.allUnread - targets.length),
          },
          subscriptions: prev.subscriptions.map((s) =>
            feedDelta.has(s.feedId)
              ? { ...s, unreadCount: Math.max(0, s.unreadCount - (feedDelta.get(s.feedId) ?? 0)) }
              : s
          ),
          folders: prev.folders.map((f) =>
            folderDelta.has(f.id)
              ? { ...f, unreadCount: Math.max(0, f.unreadCount - (folderDelta.get(f.id) ?? 0)) }
              : f
          ),
        };
      });
      void api.markBatchRead(Array.from(targetIds), true).catch(() => {
        void refreshSidebar();
      });
    },
    [refreshSidebar]
  );

  useMarkReadOnScroll({
    enabled:
      Boolean(user) &&
      !showPricing &&
      !showAdmin &&
      !showMarketingHome &&
      preferences.markReadOnScroll &&
      activeStream.type !== 'dashboard' &&
      activeStream.type !== 'starred' &&
      activeStream.type !== 'read_later' &&
      effectiveViewMode !== 'column',
    containerRef: mainScrollRef,
    articles,
    onMarkBatchRead: handleMarkScrollRead,
  });

  // Full keyboard shortcut wiring
  useKeyboardShortcuts({
    enabled: Boolean(user) && !showPricing && !showAdmin && !showMarketingHome,
    hasModalOpen: hasBlockingModal,
    hasArticleOverlayOpen: overlayOpen,
    onChordChange: setActiveChord,

    onNextArticle: (open) => {
      if (articles.length === 0) return;
      const next = selectedIndex < articles.length - 1 ? selectedIndex + 1 : articles.length - 1;
      selectArticleAt(next, open);
    },
    onPrevArticle: (open) => {
      if (articles.length === 0) return;
      const prev = selectedIndex > 0 ? selectedIndex - 1 : 0;
      selectArticleAt(prev, open);
    },
    onSpaceScrollOrNext: (reverse) => {
      const container = overlayOpen
        ? modalScrollRef.current
        : effectiveViewMode === 'column'
        ? columnReadingPaneRef.current
        : mainScrollRef.current;

      const hasOpenReading =
        overlayOpen ||
        effectiveViewMode === 'column' ||
        effectiveViewMode === 'expanded' ||
        Boolean(expandedArticleId);

      if (container && hasOpenReading && selectedIndex >= 0) {
        const step = Math.max(240, Math.floor(container.clientHeight * 0.82));
        if (!reverse) {
          const remaining = container.scrollHeight - container.scrollTop - container.clientHeight;
          if (remaining > 28) {
            container.scrollBy({ top: step, behavior: 'smooth' });
            return;
          }
        } else {
          if (container.scrollTop > 28) {
            container.scrollBy({ top: -step, behavior: 'smooth' });
            return;
          }
        }
      }

      if (!reverse) {
        if (selectedIndex < articles.length - 1) {
          selectArticleAt(selectedIndex + 1, true);
        } else {
          jumpToNextUnreadFeed();
        }
      } else if (selectedIndex > 0) {
        selectArticleAt(selectedIndex - 1, true);
      }
    },
    onToggleOpenArticle: () => {
      if (articles.length === 0) return;
      const idx = selectedIndex >= 0 ? selectedIndex : 0;
      if (
        activeStream.type === 'dashboard' ||
        effectiveViewMode === 'card' ||
        effectiveViewMode === 'magazine'
      ) {
        if (overlayOpen) setOverlayOpen(false);
        else selectArticleAt(idx, true);
      } else if (effectiveViewMode === 'list') {
        toggleExpandAt(idx);
      } else {
        selectArticleAt(idx, true);
      }
    },
    onOpenOriginal: (background) => {
      if (!selectedArticle) return;
      telemetry.trackOutboundClick(
        selectedArticle.id,
        selectedArticle.feedId,
        overlayOpen ? 'modal' : effectiveViewMode
      );
      openUrlInNewTab(selectedArticle.url, background);
      if (!selectedArticle.isRead) void setArticleReadState(selectedArticle, true, true);
      pushToast(background ? 'Opened in background tab' : 'Opened original article');
    },
    onExtractArticle: () => {
      if (!selectedArticle) return;
      if (
        activeStream.type === 'dashboard' ||
        effectiveViewMode === 'card' ||
        effectiveViewMode === 'magazine'
      ) {
        if (!overlayOpen) setOverlayOpen(true);
      } else if (effectiveViewMode === 'list' && expandedArticleId !== selectedArticle.id) {
        setExpandedArticleId(selectedArticle.id);
      }
      void toggleExtract(selectedArticle);
    },
    onEscape: () => {
      if (pendingMarkAllConfirm) setPendingMarkAllConfirm(null);
      else if (quickAccessScope) setQuickAccessScope(null);
      else if (showShortcuts) setShowShortcuts(false);
      else if (showAddFeed) setShowAddFeed(false);
      else if (showRules) setShowRules(false);
      else if (showPreferences) setShowPreferences(false);
      else if (tagPopoverArticleId) setTagPopoverArticleId(null);
      else if (mobileSidebarOpen) setMobileSidebarOpen(false);
      else if (overlayOpen) setOverlayOpen(false);
      else if (expandedArticleId) setExpandedArticleId(null);
      else if (highlightedSidebarKey) setHighlightedSidebarKey(null);
    },
    onToggleRead: () => {
      if (!selectedArticle) return;
      void setArticleReadState(selectedArticle, !selectedArticle.isRead);
    },
    onToggleStar: () => {
      if (!selectedArticle) return;
      void toggleStar(selectedArticle);
    },
    onToggleReadLater: () => {
      if (!selectedArticle) return;
      void toggleReadLater(selectedArticle);
    },
    onOpenTagPopover: () => {
      if (!selectedArticle) return;
      setTagPopoverArticleId(selectedArticle.id);
    },
    onMarkAllRead: () => {
      void handleMarkAllRead();
    },
    onMarkBelowRead: () => {
      if (selectedIndex >= 0) void handleMarkBatchDirection(selectedIndex, 'below');
    },
    onMarkAboveRead: () => {
      if (selectedIndex >= 0) void handleMarkBatchDirection(selectedIndex, 'above');
    },
    onSetViewMode: (mode) => {
      void handleChangeViewMode(mode);
    },
    onSetFilterMode: (filter: FilterMode) => {
      updatePrefs({ filterMode: filter });
      pushToast(filter === 'unread' ? 'Filter: Unread only' : 'Filter: All articles');
    },
    onAdjustFontSize: (delta) => {
      const next =
        delta === 'reset'
          ? 16
          : Math.max(13, Math.min(22, preferences.fontSize + delta));
      updatePrefs({ fontSize: next });
      pushToast(`Text size: ${next}px`);
    },
    onToggleSidebar: () => {
      if (isMobile) {
        setMobileSidebarOpen((v) => !v);
      } else {
        updatePrefs({ sidebarCollapsed: !preferences.sidebarCollapsed });
      }
    },
    onSidebarMove: (delta, openImmediately) => {
      if (sidebarNavItems.length === 0) return;
      const refKey = highlightedSidebarKey || streamKey(activeStream);
      const curr = sidebarNavItems.findIndex((i) => i.key === refKey);
      const nextIdx =
        curr === -1
          ? 0
          : (curr + delta + sidebarNavItems.length) % sidebarNavItems.length;
      const targetItem = sidebarNavItems[nextIdx];
      if (!targetItem) return;
      if (openImmediately) {
        navigateToStream(targetItem.target);
        pushToast(targetItem.label);
      } else {
        setHighlightedSidebarKey(targetItem.key);
      }
    },
    onSidebarOpenHighlighted: () => {
      if (!highlightedSidebarKey) return;
      const item = sidebarNavItems.find((i) => i.key === highlightedSidebarKey);
      if (item) {
        navigateToStream(item.target);
        pushToast(item.label);
      }
    },
    onSidebarToggleFolder: () => {
      const keyToCheck = highlightedSidebarKey || streamKey(activeStream);
      const item = sidebarNavItems.find((i) => i.key === keyToCheck);
      if (item?.isFolder && item.folderId) {
        const folder = sidebar.folders.find((f) => f.id === item.folderId);
        if (folder) {
          void api
            .updateFolder(folder.id, { collapsed: !folder.collapsed })
            .then((res) => setSidebar(res.sidebar));
        }
      }
    },
    onOpenQuickAccess: (scope) => setQuickAccessScope(scope),
    onGoAll: () => {
      navigateToStream({ type: 'all' });
      pushToast('All Articles');
    },
    onGoStarred: () => {
      navigateToStream({ type: 'starred' });
      pushToast('Starred');
    },
    onGoReadLater: () => {
      navigateToStream({ type: 'read_later' });
      pushToast('Read Later');
    },
    onGoDashboard: () => {
      navigateToStream({ type: 'dashboard' });
      pushToast('Dashboard');
    },
    onFocusSearch: () => {
      setQuickAccessScope((prev) => (prev ? null : 'all'));
    },
    onRefresh: () => {
      void handleRefresh();
    },
    onOpenAddFeed: () => setShowAddFeed(true),
    onOpenShortcutsHelp: () => setShowShortcuts(true),
  });

  const handleSwitchDevPlan = useCallback(
    async (nextPlan: PlanTier) => {
      try {
        const res = await api.setDevPlan(nextPlan);
        setUser(res.user);
        pushToast(`Switched to ${res.limits.name} plan (local dev)`);
        await Promise.all([refreshSidebar(), loadArticles(null, false)]);
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Failed to switch plan');
      }
    },
    [pushToast, refreshSidebar, loadArticles]
  );

  const handleSelectFeed = useCallback(
    (feedId: string) => {
      const sub = sidebar.subscriptions.find((s) => s.feedId === feedId);
      if (!sub) {
        pushToast('You are no longer subscribed to this feed');
        return;
      }
      setOverlayOpen(false);
      setExpandedArticleId(null);
      navigateToStream({ type: 'feed', id: feedId });
    },
    [sidebar.subscriptions, navigateToStream, pushToast]
  );

  if (showPricing) {
    return (
      <>
        <PricingPage
          user={user}
          onBackToReader={closeStandaloneToReader}
          onGoToHome={() => openHomePage(Boolean(user))}
          onGoToAuth={openAuthPage}
          onSelectPlan={(plan) => {
            if (!user) {
              openAuthPage('register');
              return;
            }
            if (plan === user.plan) {
              closeStandaloneToReader();
              return;
            }
            if (devPlanSwitchEnabled) {
              void handleSwitchDevPlan(plan);
              return;
            }
            const label = plan === 'plus' ? 'Plus' : plan === 'pro' ? 'Pro' : 'Free';
            pushToast(`${label} annual checkout coming soon`);
          }}
        />
        <ToastStack toasts={toasts} activeChord={null} />
      </>
    );
  }

  if (showMarketingHome) {
    return (
      <>
        <HomePage
          user={user}
          onGoToAuth={openAuthPage}
          onOpenPricing={openPricingPage}
          onOpenReader={closeStandaloneToReader}
        />
        <ToastStack toasts={toasts} activeChord={null} />
      </>
    );
  }

  if (!authChecked) {
    return (
      <div
        className="h-screen flex items-center justify-center"
        style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-muted)' }}
      >
        <Loader2 className="w-5 h-5 animate-spin" />
      </div>
    );
  }

  if (!user) {
    if (!showAuthScreen) {
      return (
        <HomePage
          user={null}
          onGoToAuth={openAuthPage}
          onOpenPricing={openPricingPage}
          onOpenReader={closeStandaloneToReader}
        />
      );
    }
    return (
      <AuthScreen
        key={authInitialMode}
        initialMode={authInitialMode}
        onOpenHome={() => openHomePage(false)}
        onOpenPricing={openPricingPage}
        onModeChange={(nextMode) => {
          setAuthInitialMode(nextMode);
          const nextPath = nextMode === 'register' ? '/signup' : '/login';
          if (window.location.pathname !== nextPath) {
            window.history.replaceState(null, '', nextPath);
          }
        }}
        onAuthenticated={(u) => {
          setShowAuthScreen(false);
          setShowMarketingHome(false);
          setUser(u);
          setPreferences(u.preferences);
        }}
      />
    );
  }

  if (showAdmin) {
    return (
      <>
        <AdminPage
          user={user}
          onBackToReader={closeStandaloneToReader}
          onSelfUserUpdated={async () => {
            const res = await api.me();
            if (res.user) setUser(res.user);
            await Promise.all([refreshSidebar(), loadArticles(null, false)]);
          }}
          onToast={pushToast}
        />
        <ToastStack toasts={toasts} activeChord={null} />
      </>
    );
  }

  const commonViewProps = {
    articles,
    selectedIndex,
    expandedArticleId,
    fontSize: preferences.fontSize,
    fontFamily: preferences.fontFamily,
    listDensity: preferences.listDensity,
    columnListWidth: preferences.columnListWidth,
    onChangeColumnListWidth: (width: number) => updatePrefs({ columnListWidth: width }),
    extractedIds,
    extractingId,
    autoExtractFeedIds,
    onToggleFeedAlwaysExtract: (feedId: string) => void toggleFeedAlwaysExtract(feedId),
    onSelectFeed: handleSelectFeed,
    readingPaneRef: columnReadingPaneRef,
    onSelectIndex: selectArticleAt,
    onToggleExpand: toggleExpandAt,
    onToggleRead: (a: Article) => void setArticleReadState(a, !a.isRead),
    onToggleStar: (a: Article) => void toggleStar(a),
    onToggleReadLater: (a: Article) => void toggleReadLater(a),
    onToggleExtract: (a: Article) => void toggleExtract(a),
    onOpenTags: (a: Article) => setTagPopoverArticleId(a.id),
    onOpenOriginal: (a: Article) => {
      telemetry.trackOutboundClick(a.id, a.feedId, effectiveViewMode);
      openUrlInNewTab(a.url, false);
      if (!a.isRead) void setArticleReadState(a, true, true);
    },
    onTrackOutboundClick: (a: Article) => {
      telemetry.trackOutboundClick(a.id, a.feedId, effectiveViewMode);
    },
    onMarkAboveRead: (idx: number) => void handleMarkBatchDirection(idx, 'above'),
    onMarkBelowRead: (idx: number) => void handleMarkBatchDirection(idx, 'below'),
    hasMore,
    loadingMore,
    onLoadMore: () => {
      if (nextCursor) void loadArticles(nextCursor, true);
    },
  };

  const sidebarProps = {
    user,
    sidebar,
    activeStream,
    highlightedSidebarKey,
    sidebarFilterMode: preferences.sidebarFilterMode,
    onChangeSidebarFilterMode: (mode: FilterMode) => updatePrefs({ sidebarFilterMode: mode }),
    sidebarSortMode: preferences.sidebarSortMode,
    onChangeSidebarSortMode: (mode: 'alpha' | 'unread') => updatePrefs({ sidebarSortMode: mode }),
    onMarkStreamRead: (target: StreamTarget, label: string) => void handleMarkAllRead(target, label),
    onSelectStream: (target: StreamTarget) => {
      navigateToStream(target);
    },
    onToggleFolderCollapse: (folderId: string, collapsed: boolean) => {
      setSidebar((prev) => ({
        ...prev,
        folders: prev.folders.map((f) => (f.id === folderId ? { ...f, collapsed } : f)),
      }));
      void api.updateFolder(folderId, { collapsed }).then((res) => setSidebar(res.sidebar));
    },
    onCreateFolder: async (name: string) => {
      try {
        const res = await api.createFolder(name);
        setSidebar(res.sidebar);
        pushToast(`Created folder "${name}"`);
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Failed to create folder');
      }
    },
    onReorderFolders: async (folderIds: string[]) => {
      // Optimistic reorder
      setSidebar((prev) => {
        const map = new Map(prev.folders.map((f) => [f.id, f]));
        const ordered = folderIds
          .map((id, idx) => {
            const f = map.get(id);
            return f ? { ...f, sortOrder: idx } : null;
          })
          .filter((f): f is NonNullable<typeof f> => f !== null);
        return { ...prev, folders: ordered };
      });

      try {
        const res = await api.reorderFolders(folderIds);
        setSidebar(res.sidebar);
      } catch {
        void refreshSidebar();
        pushToast('Failed to reorder folders');
      }
    },
    onReorderSubscriptions: async (
      items: Array<{ id: string; folderId: string | null; sortOrder: number }>,
      expandFolderId?: string | null,
      toastMessage?: string
    ) => {
      const updateMap = new Map(items.map((item) => [item.id, item]));

      // Optimistic reorder & unread count recalculation
      setSidebar((prev) => {
        const nextSubs = prev.subscriptions
          .map((s) => {
            const patch = updateMap.get(s.id);
            return patch ? { ...s, folderId: patch.folderId, sortOrder: patch.sortOrder } : s;
          })
          .sort((a, b) => a.sortOrder - b.sortOrder || a.title.localeCompare(b.title));

        const unreadByFolder = new Map<string, number>();
        for (const s of nextSubs) {
          if (s.folderId) {
            unreadByFolder.set(s.folderId, (unreadByFolder.get(s.folderId) ?? 0) + s.unreadCount);
          }
        }
        const nextFolders = prev.folders.map((f) => ({
          ...f,
          unreadCount: unreadByFolder.get(f.id) ?? 0,
          collapsed: f.id === expandFolderId ? false : f.collapsed,
        }));

        return { ...prev, subscriptions: nextSubs, folders: nextFolders };
      });

      if (toastMessage) pushToast(toastMessage);

      try {
        const res = await api.reorderSubscriptions(items);
        if (expandFolderId) {
          const targetFolder = sidebar.folders.find((f) => f.id === expandFolderId);
          if (targetFolder?.collapsed) {
            const expanded = await api.updateFolder(expandFolderId, { collapsed: false });
            setSidebar(expanded.sidebar);
          } else {
            setSidebar(res.sidebar);
          }
        } else {
          setSidebar(res.sidebar);
        }
        if (activeStream.type === 'folder') {
          void loadArticles(null, false);
        }
      } catch {
        void refreshSidebar();
        pushToast('Failed to reorder feeds');
      }
    },
    onDeleteTag: async (tagId: string) => {
      const res = await api.deleteTag(tagId);
      setSidebar(res.sidebar);
      if (activeStream.type === 'tag' && activeStream.id === tagId) {
        setActiveStream({ type: 'all' });
      }
    },
    onCreateSavedSearch: async (name: string, query: string) => {
      try {
        const res = await api.createSavedSearch(name, query);
        setSidebar(res.sidebar);
        if (res.savedSearch) {
          setSearchQuery('');
          navigateToStream({ type: 'saved_search', id: res.savedSearch.id });
          pushToast(`Saved smart stream "${res.savedSearch.name}"`);
        }
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Failed to save smart stream');
      }
    },
    onDeleteSavedSearch: async (id: string) => {
      const res = await api.deleteSavedSearch(id);
      setSidebar(res.sidebar);
      if (activeStream.type === 'saved_search' && activeStream.id === id) {
        setActiveStream({ type: 'all' });
      }
      pushToast('Removed smart stream');
    },
    onOpenAddFeed: () => {
      setMobileSidebarOpen(false);
      setShowAddFeed(true);
    },
    onOpenRules: () => {
      setMobileSidebarOpen(false);
      setShowRules(true);
    },
    onOpenPreferences: () => {
      setMobileSidebarOpen(false);
      setShowPreferences(true);
    },
    onOpenShortcuts: () => {
      setMobileSidebarOpen(false);
      setShowShortcuts(true);
    },
    onOpenPricing: openPricingPage,
    onOpenAdmin: openAdminPage,
    onLogout: async () => {
      setMobileSidebarOpen(false);
      await api.logout();
      setUser(null);
      setSidebar(EMPTY_SIDEBAR);
      setArticles([]);
      setAuthInitialMode('login');
      setShowAuthScreen(true);
      window.history.pushState(null, '', '/login');
    },
  };

  return (
    <div
      className="h-[100dvh] flex overflow-hidden"
      style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      {/* Desktop persistent sidebar */}
      {!isMobile && !preferences.sidebarCollapsed && <Sidebar {...sidebarProps} />}

      {/* Mobile slide-over drawer sidebar */}
      {isMobile && mobileSidebarOpen && (
        <div
          className="fixed inset-0 z-40 flex bg-black/45 modal-backdrop-enter"
          onClick={() => setMobileSidebarOpen(false)}
        >
          <div className="h-full" onClick={(e) => e.stopPropagation()}>
            <Sidebar
              {...sidebarProps}
              isMobileDrawer
              onCloseMobileDrawer={() => setMobileSidebarOpen(false)}
            />
          </div>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        <TopBar
          streamTitle={streamTitle}
          unreadCount={streamUnread}
          viewMode={effectiveViewMode}
          filterMode={preferences.filterMode}
          sortOrder={preferences.sortOrder}
          activeSearchQuery={searchQuery}
          searchScopeLabel={
            activeStream.type === 'feed' ||
            activeStream.type === 'folder' ||
            activeStream.type === 'tag' ||
            activeStream.type === 'starred' ||
            activeStream.type === 'read_later'
              ? streamTitle
              : null
          }
          refreshing={refreshing}
          isDashboard={activeStream.type === 'dashboard'}
          onToggleSidebar={() => {
            if (isMobile) setMobileSidebarOpen((v) => !v);
            else updatePrefs({ sidebarCollapsed: !preferences.sidebarCollapsed });
          }}
          onChangeView={(mode) => void handleChangeViewMode(mode)}
          onChangeFilter={(filter) => updatePrefs({ filterMode: filter })}
          onToggleSort={() => {
            const next = preferences.sortOrder === 'newest' ? 'oldest' : 'newest';
            updatePrefs({ sortOrder: next });
            pushToast(next === 'newest' ? 'Sort: Newest first' : 'Sort: Oldest first');
          }}
          onOpenSearch={() => setQuickAccessScope('all')}
          onClearSearch={() => setSearchQuery('')}
          onSaveSearch={(query) => {
            const name = window.prompt('Name this Smart Stream:', query);
            if (name && name.trim()) {
              void sidebarProps.onCreateSavedSearch(name.trim(), query);
            }
          }}
          feedAlwaysExtract={activeFeedSubscription ? activeFeedSubscription.alwaysExtract : null}
          onToggleFeedAlwaysExtract={
            activeFeedSubscription
              ? () => void toggleFeedAlwaysExtract(activeFeedSubscription.feedId)
              : undefined
          }
          onRefresh={() => void handleRefresh()}
          onMarkAllRead={() => void handleMarkAllRead()}
        />

        {/* Main reading area */}
        <main
          ref={mainScrollRef}
          style={{ overflowAnchor: 'none' }}
          className={`flex-1 min-h-0 ${
            activeStream.type !== 'dashboard' && effectiveViewMode === 'column'
              ? 'overflow-hidden'
              : 'overflow-y-auto'
          }`}
        >
          {activeStream.type === 'dashboard' ? (
            <DashboardView
              sidebar={sidebar}
              articles={articles}
              onNavigate={(target) => navigateToStream(target)}
              onSelectArticle={(idx) => selectArticleAt(idx, true)}
              onOpenPopularArticle={(popular: PopularArticle) => {
                const existingIdx = articles.findIndex((a) => a.id === popular.articleId);
                if (existingIdx >= 0) {
                  selectArticleAt(existingIdx, true);
                  return;
                }
                telemetry.trackArticleOpen(popular.articleId, popular.feedId, 'popular');
                telemetry.trackOutboundClick(popular.articleId, popular.feedId, 'popular');
                openUrlInNewTab(popular.url, false);
              }}
              onFollowFeed={async (feedUrl: string, feedId: string | null) => {
                try {
                  const res = await api.subscribeFeed({ url: feedUrl });
                  setSidebar(res.sidebar);
                  telemetry.trackSubscribe(res.feedId || feedId || feedUrl, 'suggestions');
                  pushToast(`Subscribed to ${res.title} (${res.newArticlesCount} new articles)`);
                  return true;
                } catch (err) {
                  pushToast(err instanceof Error ? err.message : 'Failed to subscribe');
                  return false;
                }
              }}
              onToggleRead={(a) => void setArticleReadState(a, !a.isRead)}
              onToggleStar={(a) => void toggleStar(a)}
              onToggleReadLater={(a) => void toggleReadLater(a)}
              onOpenAddFeed={() => setShowAddFeed(true)}
              onLoadStarterPack={() => void handleLoadStarterPack()}
              loadingStarter={loadingStarter}
            />
          ) : loadingArticles ? (
            <div className="py-20 flex items-center justify-center gap-2 text-sm" style={{ color: 'var(--text-muted)' }}>
              <Loader2 className="w-4 h-4 animate-spin" />
              Loading articles…
            </div>
          ) : articles.length === 0 ? (
            <div className="py-20 px-6 text-center max-w-md mx-auto">
              <Inbox className="w-10 h-10 mx-auto mb-3 opacity-30" />
              <div className="text-base font-medium">
                {searchQuery
                  ? `No articles matching "${searchQuery}"`
                  : preferences.filterMode === 'unread' && activeStream.type !== 'starred'
                  ? 'All caught up'
                  : 'No articles here yet'}
              </div>
              <p className="text-xs mt-1.5 leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                {searchQuery ? (
                  activeStream.type !== 'all' ? (
                    `No matching articles found in ${streamTitle}. Try searching across all articles or switching to All.`
                  ) : (
                    'Try a different keyword or switch from Unread to All to search read articles.'
                  )
                ) : sidebar.subscriptions.length === 0 ? (
                  'Add your first feed or load the starter pack to start reading.'
                ) : preferences.filterMode === 'unread' && activeStream.type !== 'starred' ? (
                  <>
                    <span className="hidden md:inline">
                      Press Shift+2 to show all articles, r to refresh, or Space to jump to the next unread feed.
                    </span>
                    <span className="md:hidden">
                      Switch to All to see read articles, or tap refresh to check for new posts.
                    </span>
                  </>
                ) : (
                  <>
                    <span className="hidden md:inline">
                      Press r to refresh feeds or a to subscribe to new sources.
                    </span>
                    <span className="md:hidden">
                      Tap refresh to check for new posts or add a new feed from the sidebar.
                    </span>
                  </>
                )}
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                {sidebar.subscriptions.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => void handleLoadStarterPack()}
                    disabled={loadingStarter}
                    className="px-4 py-2 rounded-md text-xs font-medium text-white cursor-pointer"
                    style={{ backgroundColor: 'var(--accent)' }}
                  >
                    {loadingStarter ? 'Loading starter pack…' : 'Load starter feeds'}
                  </button>
                ) : (
                  <>
                    {searchQuery && (
                      <>
                        {activeStream.type !== 'all' && (
                          <button
                            type="button"
                            onClick={() => {
                              setUrlViewOverride(null);
                              pendingArticleIdRef.current = null;
                              setActiveStream({ type: 'all' });
                            }}
                            className="px-3.5 py-1.5 rounded-md text-xs font-medium text-white cursor-pointer hover:opacity-90"
                            style={{ backgroundColor: 'var(--accent)' }}
                          >
                            Search all articles
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setSearchQuery('')}
                          className="px-3.5 py-1.5 rounded-md border text-xs font-medium hover:bg-[var(--bg-hover)] cursor-pointer"
                          style={{ borderColor: 'var(--border-strong)' }}
                        >
                          Clear search
                        </button>
                      </>
                    )}
                    {lastMarkAllUndo && lastMarkAllUndo.streamKey === streamKey(activeStream) && (
                      <button
                        type="button"
                        disabled={undoingMarkAll}
                        onClick={() => void handleUndoMarkAllRead(lastMarkAllUndo.undo)}
                        className="px-3.5 py-1.5 rounded-md text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 hover:opacity-90"
                        style={{ backgroundColor: 'var(--accent)' }}
                      >
                        <Undo2 className="w-3.5 h-3.5" />
                        <span>{undoingMarkAll ? 'Restoring…' : 'Undo mark all read'}</span>
                      </button>
                    )}
                    {preferences.filterMode === 'unread' && activeStream.type !== 'starred' && (
                      <button
                        type="button"
                        onClick={() => updatePrefs({ filterMode: 'all' })}
                        className="px-3.5 py-1.5 rounded-md border text-xs font-medium hover:bg-[var(--bg-hover)] cursor-pointer"
                        style={{ borderColor: 'var(--border-strong)' }}
                      >
                        Show read articles
                        <span className="hidden md:inline">
                          {' '}
                          <kbd className="ml-1">Shift</kbd>+<kbd>2</kbd>
                        </span>
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          ) : effectiveViewMode === 'list' ? (
            <ListView {...commonViewProps} />
          ) : effectiveViewMode === 'expanded' ? (
            <ExpandedView {...commonViewProps} />
          ) : effectiveViewMode === 'column' ? (
            <ColumnView {...commonViewProps} />
          ) : effectiveViewMode === 'card' ? (
            <CardView {...commonViewProps} />
          ) : (
            <MagazineView {...commonViewProps} />
          )}
        </main>
      </div>

      {/* Article Reader Overlay Modal (for Card, Magazine, & Dashboard) */}
      {overlayOpen && selectedArticle && (
        <ArticleModal
          article={selectedArticle}
          hasPrev={selectedIndex > 0}
          hasNext={selectedIndex < articles.length - 1}
          fontSize={preferences.fontSize}
          fontFamily={preferences.fontFamily}
          showExtracted={extractedIds.has(selectedArticle.id)}
          extracting={extractingId === selectedArticle.id}
          alwaysExtractFeed={autoExtractFeedIds.has(selectedArticle.feedId)}
          scrollContainerRef={modalScrollRef}
          onPrev={() => selectArticleAt(selectedIndex - 1, true)}
          onNext={() => selectArticleAt(selectedIndex + 1, true)}
          onClose={() => setOverlayOpen(false)}
          onToggleRead={() => void setArticleReadState(selectedArticle, !selectedArticle.isRead)}
          onToggleStar={() => void toggleStar(selectedArticle)}
          onToggleReadLater={() => void toggleReadLater(selectedArticle)}
          onToggleExtract={() => void toggleExtract(selectedArticle)}
          onToggleAlwaysExtractFeed={() => void toggleFeedAlwaysExtract(selectedArticle.feedId)}
          onSelectFeed={handleSelectFeed}
          onOpenTags={() => setTagPopoverArticleId(selectedArticle.id)}
          onOpenOriginal={() => {
            telemetry.trackOutboundClick(selectedArticle.id, selectedArticle.feedId, 'modal');
            openUrlInNewTab(selectedArticle.url, false);
          }}
          onOutboundClick={() =>
            telemetry.trackOutboundClick(selectedArticle.id, selectedArticle.feedId, 'modal')
          }
          onMarkAboveRead={() => void handleMarkBatchDirection(selectedIndex, 'above')}
          onMarkBelowRead={() => void handleMarkBatchDirection(selectedIndex, 'below')}
        />
      )}

      {/* Tag Picker Modal */}
      {tagPopoverArticle && (
        <TagPopover
          article={tagPopoverArticle}
          allTags={sidebar.tags}
          onToggleTag={async (articleId, tagId, hasTag) => {
            const res = await api.toggleArticleTag(articleId, tagId, hasTag ? 'remove' : 'add');
            setArticles((prev) =>
              prev.map((a) => (a.id === articleId ? { ...a, tags: res.tags } : a))
            );
            void refreshSidebar();
          }}
          onCreateAndApplyTag={async (articleId, name, color) => {
            try {
              const created = await api.createTag(name, color);
              setSidebar(created.sidebar);
              const res = await api.toggleArticleTag(articleId, created.tag.id, 'add');
              setArticles((prev) =>
                prev.map((a) => (a.id === articleId ? { ...a, tags: res.tags } : a))
              );
              void refreshSidebar();
              pushToast(`Tagged "${name}"`);
            } catch (err) {
              pushToast(err instanceof Error ? err.message : 'Failed to create tag');
            }
          }}
          onClose={() => setTagPopoverArticleId(null)}
        />
      )}

      {/* Unified Slack-style Search & Quick Actions Palette (Cmd+K) */}
      {quickAccessScope && (
        <QuickAccessModal
          scope={quickAccessScope}
          initialQuery={searchQuery}
          activeSearchQuery={searchQuery}
          activeStream={activeStream}
          streamTitle={streamTitle}
          sidebar={sidebar}
          onSearchInCurrentStream={(q) => {
            if (activeStream.type === 'dashboard' || activeStream.type === 'saved_search') {
              setActiveStream({ type: 'all' });
            }
            setSearchQuery(q);
          }}
          onSearchAllArticles={(q) => {
            setUrlViewOverride(null);
            pendingArticleIdRef.current = null;
            setActiveStream({ type: 'all' });
            setSearchQuery(q);
          }}
          onClearSearch={() => setSearchQuery('')}
          onSaveSearch={(query) => {
            const name = window.prompt('Name this Smart Stream:', query);
            if (name && name.trim()) {
              void sidebarProps.onCreateSavedSearch(name.trim(), query);
            }
          }}
          onNavigate={(target) => {
            navigateToStream(target);
          }}
          onRefresh={() => void handleRefresh()}
          onMarkAllRead={() => void handleMarkAllRead()}
          onOpenAddFeed={() => setShowAddFeed(true)}
          onOpenRules={() => setShowRules(true)}
          onOpenPreferences={() => setShowPreferences(true)}
          onClose={() => setQuickAccessScope(null)}
        />
      )}

      {/* Shortcuts Guide */}
      {showShortcuts && <ShortcutsModal onClose={() => setShowShortcuts(false)} />}

      {/* Add Feed / OPML / Starter Pack */}
      {showAddFeed && (
        <AddFeedModal
          plan={user.plan}
          currentFeedCount={sidebar.subscriptions.length}
          folders={sidebar.folders}
          onSubscribed={(newSidebar, msg, feedId) => {
            setSidebar(newSidebar);
            if (feedId) telemetry.trackSubscribe(feedId, 'suggestions');
            pushToast(msg);
            if (activeStream.type === 'dashboard') {
              setActiveStream({ type: 'all' });
            } else {
              void loadArticles(null, false);
            }
          }}
          onOpenPricing={openPricingPage}
          onClose={() => setShowAddFeed(false)}
        />
      )}

      {/* Rules & Mute Filters */}
      {showRules && (
        <RulesModal
          plan={user.plan}
          folders={sidebar.folders}
          subscriptions={sidebar.subscriptions}
          tags={sidebar.tags}
          onRulesApplied={(newSidebar, msg) => {
            setSidebar(newSidebar);
            pushToast(msg);
            void loadArticles(null, false);
          }}
          onOpenPricing={openPricingPage}
          onClose={() => setShowRules(false)}
        />
      )}

      {/* Preferences */}
      {showPreferences && (
        <PreferencesModal
          user={user}
          preferences={preferences}
          devPlanSwitchEnabled={devPlanSwitchEnabled}
          onUpdate={updatePrefs}
          onSwitchDevPlan={handleSwitchDevPlan}
          onOpenPricing={openPricingPage}
          onClose={() => setShowPreferences(false)}
        />
      )}

      {/* Mark All Read confirmation modal (>20 unread articles) */}
      {pendingMarkAllConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50"
          onClick={() => setPendingMarkAllConfirm(null)}
        >
          <div
            className="w-full max-w-md rounded-xl border overflow-hidden modal-panel-enter"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
              boxShadow: 'var(--shadow-modal)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5">
              <div className="flex items-start gap-3">
                <div
                  className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                  style={{ backgroundColor: 'rgba(217, 119, 6, 0.14)', color: 'var(--star)' }}
                >
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold">
                    Mark {pendingMarkAllConfirm.count.toLocaleString()}
                    {pendingMarkAllConfirm.approximate ? '+' : ''} articles as read?
                  </h2>
                  <p className="mt-1.5 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    This will mark all unread articles in{' '}
                    <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                      {pendingMarkAllConfirm.title}
                    </span>{' '}
                    as read. You can undo right afterward if you change your mind.
                  </p>
                </div>
              </div>

              <div className="mt-5 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingMarkAllConfirm(null)}
                  className="px-3.5 py-2 rounded-md border text-xs font-medium hover:bg-[var(--bg-hover)] cursor-pointer"
                  style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  autoFocus
                  onClick={() => {
                    const target = pendingMarkAllConfirm;
                    setPendingMarkAllConfirm(null);
                    void executeMarkAllRead(target.stream, target.title);
                  }}
                  className="px-3.5 py-2 rounded-md text-xs font-medium text-white cursor-pointer hover:opacity-90"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  Mark {pendingMarkAllConfirm.count.toLocaleString()}
                  {pendingMarkAllConfirm.approximate ? '+' : ''} read
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <ToastStack toasts={toasts} activeChord={activeChord} onDismiss={dismissToast} />
    </div>
  );
};

export default App;
