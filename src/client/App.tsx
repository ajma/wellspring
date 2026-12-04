import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Copy, Loader2, Inbox, Mail, RotateCcw, Sparkles, Undo2, WifiOff } from 'lucide-react';
import {
  DEFAULT_PREFERENCES,
  MARK_UNREAD_MAX_AGE_MS,
  canMarkArticleUnread,
  getPlanLimits,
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
import { api, isNetworkError, setActiveDemoStore, type MarkAllReadUndoPayload } from './api';
import { openUrlInNewTab } from './utils/format';
import { isOpenSettingsShortcut } from '../shared/shortcuts';
import { computeShellThemeVars } from '../shared/shell-themes';
import { DemoStore, type DemoDataset } from './utils/demo-store';
import {
  clearOfflineCache,
  clearPendingOps,
  enqueuePendingOp,
  getAllOfflineArticles,
  getOfflineMeta,
  getOfflineStats,
  getPendingOps,
  saveOfflineMeta,
  upsertOfflineArticles,
} from './utils/offline-db';
import {
  applyPendingOpsToArticles,
  coalescePendingOps,
  queryOfflineArticles,
  type PendingOfflineOp,
  type PendingOfflineOpInput,
} from './utils/offline-store';
import {
  buildProfileUrl,
  buildReaderUrl,
  getAuthPathMode,
  getLegalPath,
  isAdminPath,
  isDemoPath,
  isDesignSystemPath,
  isHelpPath,
  isHomePath,
  isPricingPath,
  isProfilePath,
  isSettingsPath,
  parseProfileHandle,
  parseReaderUrl,
  type AuthPathMode,
  type LegalDoc,
} from './utils/router';
import { Sidebar, buildSidebarNavItems, streamKey } from './components/Sidebar';
import { TopBar, type StreamHeaderIcon } from './components/TopBar';
import { ShellTopBar } from './components/ShellTopBar';
import { NavRail } from './components/NavRail';
import { ListView } from './components/views/ListView';
import { ExpandedView } from './components/views/ExpandedView';
import { ColumnView } from './components/views/ColumnView';
import { CardView } from './components/views/CardView';
import { MagazineView } from './components/views/MagazineView';
import { TagPopover } from './components/TagPopover';
import type { QuickAccessScope } from './components/QuickAccessModal';
import { ToastStack, type ToastAction, type ToastItem } from './components/ToastStack';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { useMarkReadOnScroll } from './hooks/useMarkReadOnScroll';
import { useReadingTelemetry, type ActiveReadingTarget } from './hooks/useReadingTelemetry';
import type { PopularArticle, TelemetrySurface } from '../shared/telemetry';

const AuthScreen = lazy(() =>
  import('./components/AuthScreen').then((m) => ({ default: m.AuthScreen }))
);
const HomePage = lazy(() =>
  import('./components/HomePage').then((m) => ({ default: m.HomePage }))
);
const PricingPage = lazy(() =>
  import('./components/PricingPage').then((m) => ({ default: m.PricingPage }))
);
const LegalPage = lazy(() =>
  import('./components/LegalPage').then((m) => ({ default: m.LegalPage }))
);
const HelpPage = lazy(() =>
  import('./components/HelpPage').then((m) => ({ default: m.HelpPage }))
);
const AdminPage = lazy(() =>
  import('./components/AdminPage').then((m) => ({ default: m.AdminPage }))
);
const DashboardView = lazy(() =>
  import('./components/DashboardView').then((m) => ({ default: m.DashboardView }))
);
const ArticleModal = lazy(() =>
  import('./components/ArticleModal').then((m) => ({ default: m.ArticleModal }))
);
const QuickAccessModal = lazy(() =>
  import('./components/QuickAccessModal').then((m) => ({ default: m.QuickAccessModal }))
);
const ShortcutsModal = lazy(() =>
  import('./components/ShortcutsModal').then((m) => ({ default: m.ShortcutsModal }))
);
const AddFeedModal = lazy(() =>
  import('./components/AddFeedModal').then((m) => ({ default: m.AddFeedModal }))
);
const RulesModal = lazy(() =>
  import('./components/RulesModal').then((m) => ({ default: m.RulesModal }))
);
const SettingsPage = lazy(() =>
  import('./components/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);
const ProfilePage = lazy(() =>
  import('./components/ProfilePage').then((m) => ({ default: m.ProfilePage }))
);
const DesignSystemPage = import.meta.env.DEV
  ? lazy(() =>
      import('./components/DesignSystemPage').then((m) => ({ default: m.DesignSystemPage }))
    )
  : null;

const PageSuspenseFallback: React.FC = () => (
  <div
    className="h-screen flex items-center justify-center"
    style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-muted)' }}
  >
    <Loader2 className="w-5 h-5 animate-spin" />
  </div>
);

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
  const [legalDoc, setLegalDoc] = useState<LegalDoc | null>(() =>
    typeof window !== 'undefined' ? getLegalPath(window.location.pathname) : null
  );
  const [showHelp, setShowHelp] = useState<boolean>(() =>
    typeof window !== 'undefined' ? isHelpPath(window.location.pathname) : false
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
    if (
      isPricingPath(window.location.pathname) ||
      isHomePath(window.location.pathname) ||
      isHelpPath(window.location.pathname) ||
      getLegalPath(window.location.pathname) !== null
    ) {
      return false;
    }
    return true;
  });
  const [authInitialMode, setAuthInitialMode] = useState<AuthPathMode>(() =>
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
  const [showLoadingSpinner, setShowLoadingSpinner] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const loadingMoreRef = useRef(false);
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
  const [showPreferences, setShowPreferences] = useState<boolean>(() =>
    typeof window !== 'undefined' ? isSettingsPath(window.location.pathname) : false
  );
  const [showDesignSystem, setShowDesignSystem] = useState<boolean>(() =>
    import.meta.env.DEV && typeof window !== 'undefined'
      ? isDesignSystemPath(window.location.pathname)
      : false
  );
  const [profileHandle, setProfileHandle] = useState<string | null>(() =>
    typeof window !== 'undefined' ? parseProfileHandle(window.location.pathname) : null
  );
  const [tagPopoverArticleId, setTagPopoverArticleId] = useState<string | null>(null);
  const [pendingMarkAllConfirm, setPendingMarkAllConfirm] = useState<{
    stream: StreamTarget;
    title: string;
    count: number;
    approximate: boolean;
    olderThan30dCount: number | null;
    olderThan30dCutoffMs: number | null;
  } | null>(null);
  const [lastMarkAllUndo, setLastMarkAllUndo] = useState<{
    streamKey: string;
    title: string;
    undo: MarkAllReadUndoPayload;
  } | null>(null);
  const [undoingMarkAll, setUndoingMarkAll] = useState(false);

  // Offline reading & sync state (Plus & Pro)
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  );
  const [offlinePendingCount, setOfflinePendingCount] = useState(0);
  const [offlineCachedCount, setOfflineCachedCount] = useState(0);
  const [offlineLastSyncedAt, setOfflineLastSyncedAt] = useState<number | null>(null);
  const [syncingOffline, setSyncingOffline] = useState(false);
  const lastOfflineBundleAtRef = useRef<number>(0);
  const replayingOfflineRef = useRef<boolean>(false);

  // Client-only Demo Mode state (isolated in-memory store, zero DB writes)
  const [demoMode, setDemoMode] = useState(false);
  const loadingDemoRef = useRef(false);
  const demoDatasetRef = useRef<DemoDataset | null>(null);

  const canUseOffline = Boolean(!demoMode && user && getPlanLimits(user.plan).allowOfflineReading);

  const refreshOfflineStats = useCallback(async () => {
    const stats = await getOfflineStats();
    setOfflineCachedCount(stats.articleCount);
    setOfflinePendingCount(stats.pendingCount);
    setOfflineLastSyncedAt(stats.lastSyncedAt);
  }, []);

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

  // Theme + Shell Theme application
  useEffect(() => {
    const apply = () => {
      const mode = preferences.theme;
      const dark =
        mode === 'dark' ||
        (mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
      const resolved: 'light' | 'dark' = dark ? 'dark' : 'light';
      document.documentElement.dataset.theme = resolved;
      const shellVars = computeShellThemeVars(preferences.shellTheme, resolved);
      for (const [prop, val] of Object.entries(shellVars)) {
        document.documentElement.style.setProperty(prop, val);
      }
    };
    apply();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [preferences.theme, preferences.shellTheme]);

  const enterDemoMode = useCallback(
    async (pushUrl = true) => {
      if (loadingDemoRef.current) return;
      loadingDemoRef.current = true;
      try {
        let dataset = demoDatasetRef.current;
        if (!dataset) {
          const res = await fetch('/demo-data.json');
          if (!res.ok) throw new Error('Failed to load demo dataset');
          dataset = (await res.json()) as DemoDataset;
          demoDatasetRef.current = dataset;
        }
        const store = new DemoStore(dataset);
        setActiveDemoStore(store);
        const demoUser = store.getUser();
        setDemoMode(true);
        setShowMarketingHome(false);
        setShowAuthScreen(false);
        setShowPricing(false);
        setShowAdmin(false);
        setUser(demoUser);
        setPreferences({ ...demoUser.preferences });
        setUrlViewOverride(null);
        setSearchQuery('');
        setActiveStream({ type: 'all' });
        setSidebar(store.getSidebar());
        setSidebarLoaded(true);
        if (pushUrl && typeof window !== 'undefined' && !isDemoPath(window.location.pathname)) {
          window.history.pushState(null, '', '/demo');
        }
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Failed to start demo mode');
      } finally {
        loadingDemoRef.current = false;
      }
    },
    [pushToast]
  );

  const resetDemoMode = useCallback(async () => {
    const dataset = demoDatasetRef.current;
    if (!dataset) {
      await enterDemoMode(false);
      return;
    }
    const store = new DemoStore(dataset);
    setActiveDemoStore(store);
    const demoUser = store.getUser();
    setUser(demoUser);
    setPreferences({ ...demoUser.preferences });
    setSearchQuery('');
    setExpandedArticleId(null);
    setOverlayOpen(false);
    setActiveStream({ type: 'all' });
    setSidebar(store.getSidebar());
    pushToast('Demo reset to a fresh copy');
  }, [enterDemoMode, pushToast]);

  const exitDemoMode = useCallback((destination: 'home' | 'signup' = 'home') => {
    setActiveDemoStore(null);
    setDemoMode(false);
    setUser(null);
    setSidebar(EMPTY_SIDEBAR);
    setSidebarLoaded(false);
    setArticles([]);
    setExpandedArticleId(null);
    setOverlayOpen(false);
    setLastMarkAllUndo(null);
    if (destination === 'signup') {
      setShowMarketingHome(false);
      setAuthInitialMode('register');
      setShowAuthScreen(true);
      window.history.pushState(null, '', '/signup');
    } else {
      setShowAuthScreen(false);
      setShowMarketingHome(false);
      window.history.pushState(null, '', '/');
    }
  }, []);

  // Initial session check (boots straight into Demo Mode on /demo, or IndexedDB fallback when offline)
  useEffect(() => {
    if (typeof window !== 'undefined' && isDemoPath(window.location.pathname)) {
      void enterDemoMode(false).finally(() => setAuthChecked(true));
      return;
    }
    void api
      .me()
      .then((res) => {
        setIsOnline(true);
        setDevPlanSwitchEnabled(Boolean(res.devPlanSwitchEnabled));
        if (res.user) {
          const initial = initialRouteRef.current;
          setUser(res.user);
          setPreferences({
            ...res.user.preferences,
            filterMode: initial.filter ?? res.user.preferences.filterMode,
            sortOrder: initial.sort ?? res.user.preferences.sortOrder,
          });
          if (getPlanLimits(res.user.plan).allowOfflineReading) {
            void saveOfflineMeta({ user: res.user }).then(() => refreshOfflineStats());
          } else {
            void clearOfflineCache();
          }
        }
      })
      .catch(async (err) => {
        if (!isNetworkError(err)) return;
        setIsOnline(false);
        const cached = await getOfflineMeta();
        if (cached?.user && getPlanLimits(cached.user.plan).allowOfflineReading) {
          const initial = initialRouteRef.current;
          setUser(cached.user);
          setPreferences({
            ...cached.user.preferences,
            filterMode: initial.filter ?? cached.user.preferences.filterMode,
            sortOrder: initial.sort ?? cached.user.preferences.sortOrder,
          });
          if (cached.sidebar) {
            setSidebar(cached.sidebar);
            setSidebarLoaded(true);
          }
          await refreshOfflineStats();
        }
      })
      .finally(() => setAuthChecked(true));
  }, [enterDemoMode, refreshOfflineStats]);

  // Load sidebar when authenticated
  const refreshSidebar = useCallback(async () => {
    try {
      const snap = await api.getSidebar();
      setSidebar(snap);
      setIsOnline(true);
      if (user && getPlanLimits(user.plan).allowOfflineReading) {
        void saveOfflineMeta({ user, sidebar: snap });
      }
      return snap;
    } catch (err) {
      if (isNetworkError(err)) {
        setIsOnline(false);
        const cached = await getOfflineMeta();
        if (cached?.sidebar) {
          setSidebar(cached.sidebar);
          return cached.sidebar;
        }
      }
      throw err;
    }
  }, [user]);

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
      .catch(() => {})
      .finally(() => setSidebarLoaded(true));
  }, [user, refreshSidebar]);

  // Helper to navigate to a stream cleanly (clears URL view override, active search, & embedded pages so new stream loads unfiltered)
  const navigateToStream = useCallback((target: StreamTarget) => {
    setShowPreferences(false);
    setShowDesignSystem(false);
    setShowHelp(false);
    setProfileHandle(null);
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
  const [articlesStreamKey, setArticlesStreamKey] = useState<string>(() =>
    streamKey(initialRouteRef.current.stream)
  );
  const [renderedViewMode, setRenderedViewMode] = useState<ViewMode>(effectiveViewMode);
  const currentStreamKey = streamKey(activeStream);
  // Only sync renderedViewMode immediately when the loaded articles match the active stream;
  // when switching streams, hold the outgoing stream's view mode until the new articles arrive.
  if (currentStreamKey === articlesStreamKey && renderedViewMode !== effectiveViewMode) {
    setRenderedViewMode(effectiveViewMode);
  }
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
          (mobile && (viewMode === 'column' || viewMode === 'list'))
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

  // Stream title, icon & unread count
  const { streamTitle, streamUnread, streamIcon } = useMemo((): {
    streamTitle: string;
    streamUnread?: number;
    streamIcon: StreamHeaderIcon | null;
  } => {
    switch (activeStream.type) {
      case 'dashboard':
        return { streamTitle: 'Dashboard', streamUnread: sidebar.counts.allUnread, streamIcon: null };
      case 'all':
        return { streamTitle: 'All Articles', streamUnread: sidebar.counts.allUnread, streamIcon: null };
      case 'starred':
        return { streamTitle: 'Starred', streamUnread: sidebar.counts.starred, streamIcon: null };
      case 'read_later':
        return { streamTitle: 'Read Later', streamUnread: sidebar.counts.readLater, streamIcon: null };
      case 'folder': {
        const f = sidebar.folders.find((x) => x.id === activeStream.id);
        return {
          streamTitle: f?.name || 'Folder',
          streamUnread: f?.unreadCount,
          streamIcon: { type: 'folder', emoji: f?.icon ?? null },
        };
      }
      case 'feed': {
        const s = sidebar.subscriptions.find((x) => x.feedId === activeStream.id);
        return {
          streamTitle: s?.title || 'Feed',
          streamUnread: s?.unreadCount,
          streamIcon: { type: 'feed', iconUrl: s?.iconUrl ?? null, kind: s?.kind },
        };
      }
      case 'tag': {
        const t = sidebar.tags.find((x) => x.id === activeStream.id);
        return { streamTitle: t ? `# ${t.name}` : 'Tag', streamUnread: t?.articleCount, streamIcon: null };
      }
      case 'saved_search': {
        const ss = sidebar.savedSearches.find((x) => x.id === activeStream.id);
        return { streamTitle: ss ? ss.name : 'Smart Stream', streamUnread: ss?.unreadCount, streamIcon: null };
      }
    }
  }, [activeStream, sidebar]);

  const inFlightArticleFetchKeyRef = useRef<string | null>(null);
  const inFlightBodyIdsRef = useRef<Set<string>>(new Set());

  // Load articles for active stream (with IndexedDB offline fallback on Plus/Pro)
  const loadArticles = useCallback(
    async (cursor: string | null = null, append = false, forceIncludeContent?: boolean) => {
      if (!user) return;
      const includeContent =
        forceIncludeContent ?? effectiveViewModeRef.current === 'expanded';
      const effectiveFilter =
        activeStream.type === 'starred' || activeStream.type === 'read_later'
          ? 'all'
          : preferences.filterMode;
      const fetchKey = append
        ? null
        : `${user.id}|${streamKey(activeStream)}|${effectiveFilter}|${preferences.sortOrder}|${searchQuery}|${includeContent ? 'full' : 'meta'}`;
      if (fetchKey && inFlightArticleFetchKeyRef.current === fetchKey) {
        return;
      }
      if (append) {
        if (loadingMoreRef.current) return;
        loadingMoreRef.current = true;
        setLoadingMore(true);
      } else {
        inFlightArticleFetchKeyRef.current = fetchKey;
        setLoadingArticles(true);
      }
      try {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          throw new TypeError('Offline');
        }
        const res = await api.getArticles({
          stream: activeStream,
          filter: effectiveFilter,
          sort: preferences.sortOrder,
          q: searchQuery || undefined,
          limit: 50,
          cursor: append ? cursor : undefined,
          includeContent,
        });
        setIsOnline(true);
        if (canUseOffline && includeContent && res.articles.length > 0) {
          void upsertOfflineArticles(res.articles).then((count) => {
            if (count > 0) setOfflineCachedCount(count);
          });
        }
        if (append) {
          setArticles((prev) => {
            const seen = new Set(prev.map((a) => a.id));
            return [...prev, ...res.articles.filter((a) => !seen.has(a.id))];
          });
        } else {
          setArticles(res.articles);
          setArticlesStreamKey(streamKey(activeStream));
          setRenderedViewMode(effectiveViewModeRef.current);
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
        if (isNetworkError(err)) {
          setIsOnline(false);
          if (canUseOffline && !append) {
            const [cachedArticles, pendingOps] = await Promise.all([
              getAllOfflineArticles(),
              getPendingOps(),
            ]);
            const reconciled = applyPendingOpsToArticles(cachedArticles, pendingOps);
            const localArticles = queryOfflineArticles(reconciled, {
              stream: activeStream,
              filter: effectiveFilter,
              sort: preferences.sortOrder,
              q: searchQuery || undefined,
            });
            setArticles(localArticles);
            setArticlesStreamKey(streamKey(activeStream));
            setRenderedViewMode(effectiveViewModeRef.current);
            setHasMore(false);
            setNextCursor(null);
            setSelectedIndex(
              localArticles.length > 0 &&
                effectiveViewModeRef.current === 'column' &&
                !isMobileRef.current
                ? 0
                : -1
            );
            setExpandedArticleId(null);
            setOverlayOpen(false);
            if (mainScrollRef.current) mainScrollRef.current.scrollTop = 0;
            pendingArticleIdRef.current = null;
            return;
          }
        }
        pushToast(err instanceof Error ? err.message : 'Failed to load articles');
        pendingArticleIdRef.current = null;
      } finally {
        if (fetchKey && inFlightArticleFetchKeyRef.current === fetchKey) {
          inFlightArticleFetchKeyRef.current = null;
        }
        setLoadingArticles(false);
        loadingMoreRef.current = false;
        setLoadingMore(false);
      }
    },
    [
      user,
      canUseOffline,
      activeStream,
      preferences.filterMode,
      preferences.sortOrder,
      searchQuery,
      hydrateArticleFromUrl,
      pushToast,
    ]
  );

  // Sync offline reading bundle (recent unread + Starred/Read Later) for Plus & Pro
  const syncOfflineBundle = useCallback(
    async (force = false) => {
      if (!user || !canUseOffline) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      const now = Date.now();
      if (!force && now - lastOfflineBundleAtRef.current < 5 * 60 * 1000) return;
      lastOfflineBundleAtRef.current = now;
      setSyncingOffline(true);
      try {
        const res = await api.getOfflineBundle();
        const count = await upsertOfflineArticles(res.articles);
        await saveOfflineMeta({ user, lastSyncedAt: res.syncedAt });
        setOfflineCachedCount(count);
        setOfflineLastSyncedAt(res.syncedAt);
        if (force) {
          pushToast(`Cached ${count} articles for offline reading`);
        }
      } catch (err) {
        if (force) {
          pushToast(err instanceof Error ? err.message : 'Failed to sync offline cache');
        }
      } finally {
        setSyncingOffline(false);
      }
    },
    [user, canUseOffline, pushToast]
  );

  // Replay queued offline mutations with per-field LWW timestamps on reconnect
  const replayPendingOfflineOps = useCallback(async () => {
    if (!user || !canUseOffline || replayingOfflineRef.current) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const rawOps = await getPendingOps();
    if (rawOps.length === 0) {
      setOfflinePendingCount(0);
      return;
    }
    replayingOfflineRef.current = true;
    try {
      const ops = coalescePendingOps(rawOps);
      for (const op of ops) {
        if (op.kind === 'read') {
          await api.setArticleRead(op.articleId, op.isRead, op.clientUpdatedAt);
        } else if (op.kind === 'star') {
          await api.setArticleStarred(op.articleId, op.isStarred, op.clientUpdatedAt);
        } else if (op.kind === 'read_later') {
          await api.setArticleReadLater(op.articleId, op.isReadLater, op.clientUpdatedAt);
        } else if (op.kind === 'mark_batch_read') {
          await api.markBatchRead(op.articleIds, op.isRead, op.clientUpdatedAt);
        } else if (op.kind === 'mark_all_read') {
          await api.markAllRead(op.stream, op.olderThanMs, op.clientUpdatedAt);
        }
      }
      await clearPendingOps();
      setOfflinePendingCount(0);
      pushToast(`Synced ${ops.length} offline ${ops.length === 1 ? 'change' : 'changes'}`);
      await Promise.all([refreshSidebar(), loadArticles(null, false)]);
      void syncOfflineBundle(false);
    } catch (err) {
      if (isNetworkError(err)) {
        setIsOnline(false);
      }
    } finally {
      replayingOfflineRef.current = false;
    }
  }, [user, canUseOffline, pushToast, refreshSidebar, loadArticles, syncOfflineBundle]);

  // Listen for browser online/offline transitions
  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      void replayPendingOfflineOps();
    };
    const onOffline = () => {
      setIsOnline(false);
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [replayPendingOfflineOps]);

  // Background offline sync + pending queue replay after sign-in on Plus/Pro.
  // Deferred until after initial render/idle so the 1+ MB offline bundle never
  // competes with initial page load or LCP.
  const offlineBootSyncedUserIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!user || !sidebarLoaded || !canUseOffline || !isOnline) return;
    if (offlineBootSyncedUserIdRef.current === user.id) return;

    let cancelled = false;
    let idleId: number | null = null;
    const runSync = () => {
      if (cancelled) return;
      offlineBootSyncedUserIdRef.current = user.id;
      void replayPendingOfflineOps().then(() => syncOfflineBundle(false));
    };

    const timerId = window.setTimeout(() => {
      if (cancelled) return;
      if (typeof window.requestIdleCallback === 'function') {
        idleId = window.requestIdleCallback(runSync, { timeout: 2000 });
      } else {
        runSync();
      }
    }, 3500);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
      if (idleId !== null && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(idleId);
      }
    };
  }, [user, sidebarLoaded, canUseOffline, isOnline, replayPendingOfflineOps, syncOfflineBundle]);

  const queueOfflineOp = useCallback(
    async (op: PendingOfflineOpInput, updatedArticle?: Article) => {
      const fullOp = {
        ...op,
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      } as PendingOfflineOp;
      const count = await enqueuePendingOp(fullOp);
      setOfflinePendingCount(count);
      if (updatedArticle) {
        void upsertOfflineArticles([updatedArticle]);
      }
    },
    []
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
    setLegalDoc(null);
    setShowHelp(false);
    setShowAdmin(false);
    setShowPreferences(false);
    setShowDesignSystem(false);
    setProfileHandle(null);
    setShowMarketingHome(false);
    setShowPricing(true);
    if (!isPricingPath(window.location.pathname)) {
      window.history.pushState(null, '', '/pricing');
    }
    window.scrollTo({ top: 0 });
  }, []);

  const openLegalPage = useCallback((doc: LegalDoc) => {
    setMobileSidebarOpen(false);
    setShowPricing(false);
    setShowHelp(false);
    setShowAdmin(false);
    setShowPreferences(false);
    setShowDesignSystem(false);
    setProfileHandle(null);
    setShowMarketingHome(false);
    setShowAuthScreen(false);
    setLegalDoc(doc);
    const nextPath = doc === 'privacy' ? '/privacy' : '/terms';
    if (window.location.pathname !== nextPath) {
      window.history.pushState(null, '', nextPath);
    }
    window.scrollTo({ top: 0 });
  }, []);

  const openHelpPage = useCallback((helpPath = '/help') => {
    setMobileSidebarOpen(false);
    setShowPricing(false);
    setLegalDoc(null);
    setShowAdmin(false);
    setShowPreferences(false);
    setShowDesignSystem(false);
    setProfileHandle(null);
    setShowMarketingHome(false);
    setShowAuthScreen(false);
    setShowHelp(true);
    if (window.location.pathname !== helpPath) {
      window.history.pushState(null, '', helpPath);
    }
    window.scrollTo({ top: 0 });
  }, []);

  const openAdminPage = useCallback(() => {
    setMobileSidebarOpen(false);
    setLegalDoc(null);
    setShowHelp(false);
    setShowPricing(false);
    setShowPreferences(false);
    setShowDesignSystem(false);
    setProfileHandle(null);
    setShowMarketingHome(false);
    setShowAdmin(true);
    if (!isAdminPath(window.location.pathname)) {
      window.history.pushState(null, '', '/admin');
    }
    window.scrollTo({ top: 0 });
  }, []);

  const openSettingsPage = useCallback((sectionPath = '/settings') => {
    setMobileSidebarOpen(false);
    setLegalDoc(null);
    setShowHelp(false);
    setShowPricing(false);
    setShowAdmin(false);
    setShowDesignSystem(false);
    setProfileHandle(null);
    setShowMarketingHome(false);
    setShowPreferences(true);
    if (window.location.pathname !== sectionPath) {
      window.history.pushState(null, '', sectionPath);
    }
    window.scrollTo({ top: 0 });
  }, []);

  const openDesignSystemPage = useCallback((sectionPath = '/design-system') => {
    if (!import.meta.env.DEV) return;
    setMobileSidebarOpen(false);
    setLegalDoc(null);
    setShowHelp(false);
    setShowPricing(false);
    setShowAdmin(false);
    setShowPreferences(false);
    setProfileHandle(null);
    setShowMarketingHome(false);
    setShowDesignSystem(true);
    if (window.location.pathname !== sectionPath) {
      window.history.pushState(null, '', sectionPath);
    }
    window.scrollTo({ top: 0 });
  }, []);

  const openProfilePage = useCallback((handle: string) => {
    const clean = handle.replace(/^@+/, '').trim().toLowerCase();
    if (!clean) return;
    setMobileSidebarOpen(false);
    setLegalDoc(null);
    setShowHelp(false);
    setShowPricing(false);
    setShowAdmin(false);
    setShowPreferences(false);
    setShowDesignSystem(false);
    setShowMarketingHome(false);
    setProfileHandle(clean);
    const nextUrl = buildProfileUrl(clean);
    if (window.location.pathname !== nextUrl) {
      window.history.pushState(null, '', nextUrl);
    }
    window.scrollTo({ top: 0 });
  }, []);

  const openHomePage = useCallback((loggedIn = false) => {
    setLegalDoc(null);
    setShowHelp(false);
    setShowPricing(false);
    setShowAdmin(false);
    setShowPreferences(false);
    setShowDesignSystem(false);
    setProfileHandle(null);
    setShowAuthScreen(false);
    setShowMarketingHome(loggedIn);
    const targetPath = loggedIn ? '/home' : '/';
    if (window.location.pathname !== targetPath) {
      window.history.pushState(null, '', targetPath);
    }
    window.scrollTo({ top: 0 });
  }, []);

  const openAuthPage = useCallback((mode: AuthPathMode) => {
    setAuthInitialMode(mode);
    setLegalDoc(null);
    setShowHelp(false);
    setShowPricing(false);
    setShowAdmin(false);
    setShowPreferences(false);
    setShowDesignSystem(false);
    setProfileHandle(null);
    setShowMarketingHome(false);
    setShowAuthScreen(true);
    const targetPath =
      mode === 'register'
        ? '/signup'
        : mode === 'forgot'
        ? '/forgot-password'
        : mode === 'reset'
        ? '/reset-password'
        : '/login';
    if (window.location.pathname !== targetPath) {
      window.history.pushState(null, '', targetPath);
    }
    window.scrollTo({ top: 0 });
  }, []);

  const closeStandaloneToReader = useCallback(() => {
    setLegalDoc(null);
    setShowHelp(false);
    setShowPricing(false);
    setShowAdmin(false);
    setShowPreferences(false);
    setShowDesignSystem(false);
    setProfileHandle(null);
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
      isHelpPath(window.location.pathname) ||
      getLegalPath(window.location.pathname) !== null ||
      isAdminPath(window.location.pathname) ||
      isSettingsPath(window.location.pathname) ||
      isDesignSystemPath(window.location.pathname) ||
      isProfilePath(window.location.pathname) ||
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
      if (isHelpPath(path)) {
        setShowPricing(false);
        setLegalDoc(null);
        setShowAdmin(false);
        setShowPreferences(false);
        setShowDesignSystem(false);
        setProfileHandle(null);
        setShowMarketingHome(false);
        setShowAuthScreen(false);
        setShowHelp(true);
        setMobileSidebarOpen(false);
        return;
      }
      setShowHelp(false);
      const nextLegal = getLegalPath(path);
      if (nextLegal) {
        setShowPricing(false);
        setShowAdmin(false);
        setShowPreferences(false);
        setShowDesignSystem(false);
        setProfileHandle(null);
        setShowMarketingHome(false);
        setShowAuthScreen(false);
        setLegalDoc(nextLegal);
        setMobileSidebarOpen(false);
        return;
      }
      setLegalDoc(null);
      if (isPricingPath(path)) {
        setShowAdmin(false);
        setShowPreferences(false);
        setShowDesignSystem(false);
        setProfileHandle(null);
        setShowMarketingHome(false);
        setShowPricing(true);
        setMobileSidebarOpen(false);
        return;
      }
      if (isAdminPath(path)) {
        setShowPricing(false);
        setShowPreferences(false);
        setShowDesignSystem(false);
        setProfileHandle(null);
        setShowMarketingHome(false);
        setShowAdmin(true);
        setMobileSidebarOpen(false);
        return;
      }
      if (isSettingsPath(path)) {
        setShowPricing(false);
        setShowAdmin(false);
        setShowDesignSystem(false);
        setProfileHandle(null);
        setShowMarketingHome(false);
        setShowPreferences(true);
        setMobileSidebarOpen(false);
        return;
      }
      if (import.meta.env.DEV && isDesignSystemPath(path)) {
        setShowPricing(false);
        setShowAdmin(false);
        setShowPreferences(false);
        setProfileHandle(null);
        setShowMarketingHome(false);
        setShowDesignSystem(true);
        setMobileSidebarOpen(false);
        return;
      }
      const nextProfileHandle = parseProfileHandle(path);
      if (nextProfileHandle) {
        setShowPricing(false);
        setShowAdmin(false);
        setShowPreferences(false);
        setShowDesignSystem(false);
        setShowMarketingHome(false);
        setProfileHandle(nextProfileHandle);
        setMobileSidebarOpen(false);
        return;
      }
      if (cleanPath === '/home') {
        setShowPricing(false);
        setShowAdmin(false);
        setShowPreferences(false);
        setShowDesignSystem(false);
        setProfileHandle(null);
        setShowAuthScreen(false);
        setShowMarketingHome(true);
        setMobileSidebarOpen(false);
        return;
      }

      setShowPricing(false);
      setShowAdmin(false);
      setShowPreferences(false);
      setShowDesignSystem(false);
      setProfileHandle(null);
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
      const columnOpenId =
        effectiveViewMode === 'column' && !isMobile && articles.length > 0
          ? articles[Math.max(0, selectedIndex)]?.id ?? null
          : null;
      const currentOpenId =
        expandedArticleId ??
        columnOpenId ??
        (overlayOpen && selectedIndex >= 0 ? articles[selectedIndex]?.id ?? null : null);

      if (mode === 'list' && !isMobile) {
        setOverlayOpen(false);
        setExpandedArticleId(currentOpenId);
        if (columnOpenId && selectedIndex < 0) {
          setSelectedIndex(0);
        }
      } else if (
        mode === 'card' ||
        mode === 'magazine' ||
        (isMobile && (mode === 'column' || mode === 'list'))
      ) {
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
    [
      activeStream,
      sidebar,
      effectiveViewMode,
      expandedArticleId,
      overlayOpen,
      selectedIndex,
      articles,
      isMobile,
      pushToast,
      updatePrefs,
    ]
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
      const clientUpdatedAt = Date.now();
      const updatedArticle = { ...article, isRead: nextRead };
      setArticles((prev) => prev.map((a) => (a.id === article.id ? updatedArticle : a)));
      adjustUnreadCounts(article, nextRead ? -1 : 1);
      if (!silent) pushToast(nextRead ? 'Marked read' : 'Marked unread');
      if (!isOnline && canUseOffline) {
        await queueOfflineOp(
          { kind: 'read', articleId: article.id, isRead: nextRead, clientUpdatedAt },
          updatedArticle
        );
        return;
      }
      try {
        await api.setArticleRead(article.id, nextRead, clientUpdatedAt);
        if (canUseOffline) void upsertOfflineArticles([updatedArticle]);
      } catch (err) {
        if (isNetworkError(err) && canUseOffline) {
          setIsOnline(false);
          await queueOfflineOp(
            { kind: 'read', articleId: article.id, isRead: nextRead, clientUpdatedAt },
            updatedArticle
          );
          return;
        }
        // Revert on error
        setArticles((prev) =>
          prev.map((a) => (a.id === article.id ? { ...a, isRead: !nextRead } : a))
        );
        adjustUnreadCounts(article, nextRead ? 1 : -1);
        if (!silent && err instanceof Error) pushToast(err.message);
      }
    },
    [adjustUnreadCounts, pushToast, isOnline, canUseOffline, queueOfflineOp]
  );

  const toggleStar = useCallback(
    async (article: Article) => {
      const nextStar = !article.isStarred;
      const clientUpdatedAt = Date.now();
      const updatedArticle = { ...article, isStarred: nextStar };
      setArticles((prev) =>
        prev.map((a) => (a.id === article.id ? updatedArticle : a))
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
      if (!isOnline && canUseOffline) {
        await queueOfflineOp(
          { kind: 'star', articleId: article.id, isStarred: nextStar, clientUpdatedAt },
          updatedArticle
        );
        return;
      }
      try {
        await api.setArticleStarred(article.id, nextStar, clientUpdatedAt);
        if (canUseOffline) void upsertOfflineArticles([updatedArticle]);
      } catch (err) {
        if (isNetworkError(err) && canUseOffline) {
          setIsOnline(false);
          await queueOfflineOp(
            { kind: 'star', articleId: article.id, isStarred: nextStar, clientUpdatedAt },
            updatedArticle
          );
          return;
        }
        setArticles((prev) =>
          prev.map((a) => (a.id === article.id ? { ...a, isStarred: !nextStar } : a))
        );
      }
    },
    [pushToast, isOnline, canUseOffline, queueOfflineOp]
  );

  const toggleReadLater = useCallback(
    async (article: Article) => {
      const nextReadLater = !article.isReadLater;
      const clientUpdatedAt = Date.now();
      const updatedArticle = { ...article, isReadLater: nextReadLater };
      setArticles((prev) =>
        prev.map((a) => (a.id === article.id ? updatedArticle : a))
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
      if (!isOnline && canUseOffline) {
        await queueOfflineOp(
          { kind: 'read_later', articleId: article.id, isReadLater: nextReadLater, clientUpdatedAt },
          updatedArticle
        );
        return;
      }
      try {
        await api.setArticleReadLater(article.id, nextReadLater, clientUpdatedAt);
        if (canUseOffline) void upsertOfflineArticles([updatedArticle]);
      } catch (err) {
        if (isNetworkError(err) && canUseOffline) {
          setIsOnline(false);
          await queueOfflineOp(
            { kind: 'read_later', articleId: article.id, isReadLater: nextReadLater, clientUpdatedAt },
            updatedArticle
          );
          return;
        }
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
    [pushToast, isOnline, canUseOffline, queueOfflineOp]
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
          (isMobile && (effectiveViewMode === 'column' || effectiveViewMode === 'list'))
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
      if (isMobile) {
        selectArticleAt(index, true);
        return;
      }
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
    [articles, expandedArticleId, isMobile, selectArticleAt, preferences.markReadOnOpen, setArticleReadState]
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
    async (targetStream: StreamTarget, targetTitle: string, olderThanMs?: number) => {
      if (targetStream.type === 'dashboard') return;
      const isActiveStream = streamKey(targetStream) === streamKey(activeStream);
      if (isActiveStream) {
        setArticles((prev) =>
          prev.map((a) =>
            olderThanMs === undefined || a.publishedAt <= olderThanMs ? { ...a, isRead: true } : a
          )
        );
      }
      const clientUpdatedAt = Date.now();
      if (!isOnline && canUseOffline) {
        await queueOfflineOp({
          kind: 'mark_all_read',
          stream: targetStream,
          olderThanMs,
          clientUpdatedAt,
        });
        pushToast(
          olderThanMs !== undefined
            ? `Queued mark older than 30d read in ${targetTitle} (offline)`
            : `Queued mark all read in ${targetTitle} (offline)`
        );
        return;
      }
      try {
        const res = await api.markAllRead(targetStream, olderThanMs, clientUpdatedAt);
        if (isActiveStream && olderThanMs === undefined) {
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
        const message =
          olderThanMs !== undefined
            ? `Marked articles older than 30 days read in ${targetTitle}`
            : `Marked all read in ${targetTitle}`;
        if (undoPayload) {
          setLastMarkAllUndo({
            streamKey: streamKey(targetStream),
            title: targetTitle,
            undo: undoPayload,
          });
          pushToast(message, {
            durationMs: 10_000,
            action: {
              label: 'Undo',
              onClick: () => {
                void handleUndoMarkAllRead(undoPayload);
              },
            },
          });
        } else {
          pushToast(message);
        }
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Failed to mark all as read');
        await Promise.all([refreshSidebar(), loadArticles(null, false)]);
      }
    },
    [
      activeStream,
      preferences.filterMode,
      refreshSidebar,
      pushToast,
      handleUndoMarkAllRead,
      loadArticles,
      isOnline,
      canUseOffline,
      queueOfflineOp,
    ]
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
        const cutoffMs = Date.now() - MARK_UNREAD_MAX_AGE_MS;
        const targetKey = streamKey(targetStream);
        setPendingMarkAllConfirm({
          stream: targetStream,
          title: targetTitle,
          count,
          approximate,
          olderThan30dCount: null,
          olderThan30dCutoffMs: cutoffMs,
        });
        void api
          .getUnreadOlderCount(targetStream, cutoffMs)
          .then((res) => {
            setPendingMarkAllConfirm((curr) =>
              curr && streamKey(curr.stream) === targetKey
                ? { ...curr, olderThan30dCount: res.count, olderThan30dCutoffMs: res.cutoffMs }
                : curr
            );
          })
          .catch(() => {});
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
        const currentSub = sidebar.subscriptions.find((s) => s.feedId === activeStream.id);
        if (currentSub?.kind === 'newsletter') {
          const snap = await api.getSidebar();
          setSidebar(snap);
          pushToast('Checked for new newsletter issues');
        } else {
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
  }, [refreshing, activeStream, sidebar.subscriptions, loadArticles, pushToast]);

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
    if (
      effectiveViewMode === 'card' ||
      effectiveViewMode === 'magazine' ||
      (isMobile && (effectiveViewMode === 'column' || effectiveViewMode === 'list'))
    ) {
      return overlayOpen && selectedArticle ? selectedArticle.id : null;
    }
    if (effectiveViewMode === 'list') {
      return expandedArticleId;
    }
    // Desktop Column or Expanded view: active selected article
    return selectedArticle ? selectedArticle.id : null;
  }, [activeStream.type, effectiveViewMode, expandedArticleId, overlayOpen, selectedArticle, isMobile]);

  // Lazy-hydrate R2 article body when opening an article loaded as metadata-only
  useEffect(() => {
    if (!user || !openArticleId) return;
    const target = articles.find((a) => a.id === openArticleId);
    if (!target || target.bodyLoaded !== false) return;
    if (inFlightBodyIdsRef.current.has(openArticleId)) return;

    inFlightBodyIdsRef.current.add(openArticleId);
    void api
      .getArticleById(openArticleId)
      .then(({ article: hydrated }) => {
        setArticles((prev) =>
          prev.map((a) =>
            a.id === hydrated.id
              ? {
                  ...a,
                  contentHtml: hydrated.contentHtml,
                  fullContentHtml: hydrated.fullContentHtml,
                  hasContent: hydrated.hasContent,
                  hasFullContent: hydrated.hasFullContent,
                  bodyLoaded: true,
                }
              : a
          )
        );
        if (canUseOffline) {
          void upsertOfflineArticles([hydrated]);
        }
      })
      .catch(() => {
        // Fallback to summary if offline or body fetch fails
      })
      .finally(() => {
        inFlightBodyIdsRef.current.delete(openArticleId);
      });
  }, [user, openArticleId, articles, canUseOffline]);

  // When switching into Expanded view while current items only loaded metadata, hydrate bodies
  useEffect(() => {
    if (!user || activeStream.type === 'dashboard') return;
    if (effectiveViewMode !== 'expanded') return;
    if (articles.some((a) => a.bodyLoaded === false)) {
      void loadArticles(null, false, true);
    }
  }, [user, activeStream.type, effectiveViewMode, articles, loadArticles]);

  // Auto-extract opened article when its feed has "Always extract" enabled
  useEffect(() => {
    if (!openArticleId) return;
    const art = articles.find((a) => a.id === openArticleId);
    if (!art || !autoExtractFeedIds.has(art.feedId)) return;
    void ensureExtracted(art, true);
  }, [openArticleId, articles, autoExtractFeedIds, ensureExtracted]);

  // Active reading target for click & dwell-time telemetry (writes to ANALYTICS_DB)
  const activeReadingTarget: ActiveReadingTarget | null = useMemo(() => {
    if (
      !user ||
      showPricing ||
      showHelp ||
      legalDoc ||
      showAdmin ||
      showPreferences ||
      showDesignSystem ||
      profileHandle ||
      showMarketingHome ||
      !openArticleId
    ) {
      return null;
    }
    const art = articles.find((a) => a.id === openArticleId);
    if (!art) return null;
    const surface: TelemetrySurface = overlayOpen
      ? 'modal'
      : activeStream.type === 'dashboard'
        ? 'dashboard'
        : effectiveViewMode;
    return { articleId: art.id, feedId: art.feedId, surface };
  }, [
    user,
    showPricing,
    showHelp,
    legalDoc,
    showAdmin,
    showPreferences,
    showDesignSystem,
    profileHandle,
    showMarketingHome,
    openArticleId,
    articles,
    overlayOpen,
    activeStream.type,
    effectiveViewMode,
  ]);

  const telemetry = useReadingTelemetry(Boolean(user) && !demoMode, activeReadingTarget);
  const telemetryRef = useRef(telemetry);
  telemetryRef.current = telemetry;

  // Sync reader state -> browser URL (pushState on navigation, replaceState on initial normalization & search typing)
  useEffect(() => {
    if (
      demoMode ||
      showPricing ||
      showHelp ||
      legalDoc ||
      showAdmin ||
      showPreferences ||
      showDesignSystem ||
      profileHandle ||
      showMarketingHome
    )
      return;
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
    demoMode,
    showPricing,
    showHelp,
    legalDoc,
    showAdmin,
    showPreferences,
    showDesignSystem,
    profileHandle,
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
    if (profileHandle) {
      document.title = `@${profileHandle} · Wellspring Reader`;
      return;
    }
    if (showAdmin) {
      document.title = 'Admin · Wellspring';
      return;
    }
    if (showPreferences) {
      document.title = 'Settings · Wellspring Reader';
      return;
    }
    if (import.meta.env.DEV && showDesignSystem) {
      document.title = 'Design System · Wellspring';
      return;
    }
    if (showHelp) {
      document.title = 'Help Center · Wellspring Reader';
      return;
    }
    if (legalDoc) {
      document.title = `${legalDoc === 'privacy' ? 'Privacy Policy' : 'Terms of Service'} · Wellspring Reader`;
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
        ? `${
            authInitialMode === 'register'
              ? 'Create account'
              : authInitialMode === 'forgot' || authInitialMode === 'reset'
              ? 'Reset password'
              : 'Sign in'
          } · Wellspring Reader`
        : 'Wellspring Reader — Calm, fast RSS for the open web';
      return;
    }
    const openArticle = openArticleId ? articles.find((a) => a.id === openArticleId) : null;
    if (openArticle) {
      document.title = `${openArticle.title} · Wellspring`;
    } else {
      document.title = `${streamTitle} · Wellspring`;
    }
  }, [profileHandle, showAdmin, showPreferences, showDesignSystem, showHelp, legalDoc, showPricing, showMarketingHome, showAuthScreen, authInitialMode, user, openArticleId, articles, streamTitle]);

  const hasBlockingModal = Boolean(
    quickAccessScope ||
      showShortcuts ||
      showAddFeed ||
      showRules ||
      showPreferences ||
      showDesignSystem ||
      showHelp ||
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
      !showHelp &&
      !legalDoc &&
      !showPricing &&
      !showAdmin &&
      !showPreferences &&
      !showDesignSystem &&
      !profileHandle &&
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

  // Global Cmd+, / Ctrl+, shortcut to open or close Settings from anywhere in the signed-in app
  useEffect(() => {
    if (!user || showMarketingHome) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!isOpenSettingsShortcut(e)) return;
      e.preventDefault();
      setQuickAccessScope(null);
      setShowAddFeed(false);
      setShowRules(false);
      setShowShortcuts(false);
      setTagPopoverArticleId(null);
      setOverlayOpen(false);
      if (showPreferences) {
        closeStandaloneToReader();
      } else {
        openSettingsPage('/settings');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [user, showMarketingHome, showPreferences, closeStandaloneToReader, openSettingsPage]);

  // Full keyboard shortcut wiring
  useKeyboardShortcuts({
    enabled:
      Boolean(user) &&
      !showHelp &&
      !legalDoc &&
      !showPricing &&
      !showAdmin &&
      !showPreferences &&
      !showDesignSystem &&
      !profileHandle &&
      !showMarketingHome,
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
        effectiveViewMode === 'magazine' ||
        (isMobile && (effectiveViewMode === 'column' || effectiveViewMode === 'list'))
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
        effectiveViewMode === 'magazine' ||
        (isMobile && (effectiveViewMode === 'column' || effectiveViewMode === 'list'))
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

  // Suppress loading spinner flash on fast stream switches (< 150ms)
  useEffect(() => {
    if (!loadingArticles) {
      setShowLoadingSpinner(false);
      return;
    }
    const timer = window.setTimeout(() => setShowLoadingSpinner(true), 150);
    return () => window.clearTimeout(timer);
  }, [loadingArticles]);

  if (showHelp && !user) {
    return (
      <div key="page-help" className="page-transition-enter min-h-[100dvh]">
        <Suspense fallback={<PageSuspenseFallback />}>
          <HelpPage
            user={null}
            onBack={() => openHomePage(false)}
            onOpenPricing={openPricingPage}
            onOpenLegal={openLegalPage}
          />
        </Suspense>
        <ToastStack toasts={toasts} activeChord={null} />
      </div>
    );
  }

  if (legalDoc) {
    return (
      <div key={`page-legal-${legalDoc}`} className="page-transition-enter min-h-[100dvh]">
        <Suspense fallback={<PageSuspenseFallback />}>
          <LegalPage
            doc={legalDoc}
            user={user}
            onSelectDoc={openLegalPage}
            onOpenPricing={openPricingPage}
            onOpenHelp={() => openHelpPage('/help')}
            onBack={() => (user ? closeStandaloneToReader() : openHomePage(false))}
          />
        </Suspense>
        <ToastStack toasts={toasts} activeChord={null} />
      </div>
    );
  }

  if (showPricing) {
    return (
      <div key="page-pricing" className="page-transition-enter min-h-[100dvh]">
        <Suspense fallback={<PageSuspenseFallback />}>
          <PricingPage
            user={user}
            onBackToReader={closeStandaloneToReader}
            onGoToHome={() => openHomePage(Boolean(user))}
            onGoToAuth={openAuthPage}
            onOpenLegal={openLegalPage}
            onOpenHelp={() => openHelpPage('/help')}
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
        </Suspense>
        <ToastStack toasts={toasts} activeChord={null} />
      </div>
    );
  }

  if (showMarketingHome) {
    return (
      <div key="page-home" className="page-transition-enter min-h-[100dvh]">
        <Suspense fallback={<PageSuspenseFallback />}>
          <HomePage
            user={user}
            onGoToAuth={openAuthPage}
            onOpenPricing={openPricingPage}
            onOpenLegal={openLegalPage}
            onOpenHelp={() => openHelpPage('/help')}
            onOpenReader={closeStandaloneToReader}
            onStartDemo={() => void enterDemoMode(true)}
          />
        </Suspense>
        <ToastStack toasts={toasts} activeChord={null} />
      </div>
    );
  }

  if (!authChecked) {
    return <PageSuspenseFallback />;
  }

  if (!user) {
    if (profileHandle) {
      return (
        <div key={`page-profile-${profileHandle}`} className="page-transition-enter min-h-[100dvh]">
          <Suspense fallback={<PageSuspenseFallback />}>
            <ProfilePage
              handle={profileHandle}
              viewer={null}
              subscribedFeedUrls={new Set<string>()}
              onFollowFeed={async () => false}
              onBackToReader={closeStandaloneToReader}
              onOpenSettingsAccount={() => openAuthPage('login')}
              onGoToHome={() => openHomePage(false)}
              onGoToAuth={openAuthPage}
            />
          </Suspense>
          <ToastStack toasts={toasts} activeChord={null} />
        </div>
      );
    }
    if (!showAuthScreen) {
      return (
        <div key="page-home-guest" className="page-transition-enter min-h-[100dvh]">
          <Suspense fallback={<PageSuspenseFallback />}>
            <HomePage
              user={null}
              onGoToAuth={openAuthPage}
              onOpenPricing={openPricingPage}
              onOpenLegal={openLegalPage}
              onOpenHelp={() => openHelpPage('/help')}
              onOpenReader={closeStandaloneToReader}
              onStartDemo={() => void enterDemoMode(true)}
            />
          </Suspense>
        </div>
      );
    }
    return (
      <div key={`page-auth-${authInitialMode}`} className="page-transition-enter min-h-[100dvh]">
        <Suspense fallback={<PageSuspenseFallback />}>
          <AuthScreen
            key={authInitialMode}
            initialMode={authInitialMode}
            onOpenHome={() => openHomePage(false)}
            onOpenPricing={openPricingPage}
            onOpenLegal={openLegalPage}
            onModeChange={(nextMode) => {
              setAuthInitialMode(nextMode);
              const nextPath =
                nextMode === 'register'
                  ? '/signup'
                  : nextMode === 'forgot'
                  ? '/forgot-password'
                  : nextMode === 'reset'
                  ? '/reset-password'
                  : '/login';
              if (window.location.pathname !== nextPath) {
                window.history.replaceState(null, '', nextPath);
              }
            }}
            onAuthenticated={(u) => {
              setShowAuthScreen(false);
              setShowMarketingHome(false);
              setUser(u);
              setPreferences(u.preferences);
              if (window.location.pathname === '/reset-password') {
                window.history.replaceState(null, '', '/all');
              }
            }}
          />
        </Suspense>
      </div>
    );
  }

  if (showAdmin) {
    return (
      <div key="page-admin" className="page-transition-enter min-h-[100dvh]">
        <Suspense fallback={<PageSuspenseFallback />}>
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
        </Suspense>
        <ToastStack toasts={toasts} activeChord={null} />
      </div>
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
      if (nextCursor && !loadingMoreRef.current) void loadArticles(nextCursor, true);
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
    onOpenPreferences: () => openSettingsPage('/settings'),
    onOpenFeedSettings: () => openSettingsPage('/settings/feeds'),
    onOpenPricing: openPricingPage,
    onOpenAdmin: openAdminPage,
    onOpenDesignSystem: import.meta.env.DEV ? () => openDesignSystemPage('/design-system') : undefined,
    onLogout: async () => {
      setMobileSidebarOpen(false);
      if (demoMode) {
        exitDemoMode('home');
        return;
      }
      await clearOfflineCache();
      setOfflineCachedCount(0);
      setOfflinePendingCount(0);
      setOfflineLastSyncedAt(null);
      await api.logout();
      setUser(null);
      setSidebar(EMPTY_SIDEBAR);
      setArticles([]);
      setAuthInitialMode('login');
      setShowAuthScreen(true);
      window.history.pushState(null, '', '/login');
    },
  };

  const searchScopeLabel =
    !showPreferences &&
    !showDesignSystem &&
    !showHelp &&
    !profileHandle &&
    (activeStream.type === 'feed' ||
      activeStream.type === 'folder' ||
      activeStream.type === 'tag' ||
      activeStream.type === 'starred' ||
      activeStream.type === 'read_later')
      ? streamTitle
      : null;

  const subscribedFeedUrls = new Set(sidebar.subscriptions.map((s) => s.url));

  return (
    <div
      key="page-reader"
      className="h-[100dvh] flex flex-col overflow-hidden page-transition-enter"
      style={{
        backgroundColor: 'var(--shell-frame-bg)',
        backgroundImage: 'var(--shell-frame-bg-image)',
        color: 'var(--text-primary)',
      }}
    >
      {/* Darkest top bar spanning full width with centered global search */}
      <ShellTopBar
        user={user}
        sidebarCollapsed={preferences.sidebarCollapsed}
        activeSearchQuery={searchQuery}
        searchScopeLabel={searchScopeLabel}
        onToggleSidebar={() => {
          if (isMobile) setMobileSidebarOpen((v) => !v);
          else updatePrefs({ sidebarCollapsed: !preferences.sidebarCollapsed });
        }}
        onOpenSearch={() => setQuickAccessScope('all')}
        onClearSearch={() => setSearchQuery('')}
        onSaveSearch={(query) => {
          const name = window.prompt('Name this Smart Stream:', query);
          if (name && name.trim()) {
            void sidebarProps.onCreateSavedSearch(name.trim(), query);
          }
        }}
        onOpenAddFeed={sidebarProps.onOpenAddFeed}
        onOpenHelp={() => openHelpPage('/help')}
        isHelpActive={showHelp}
        onOpenAdmin={openAdminPage}
      />

      {/* Shell body: darkest left nav rail + rounded workspace frame */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Darkest left nav bar (desktop md+ only) */}
        {!isMobile && (
          <NavRail
            user={user}
            sidebar={sidebar}
            activeStream={activeStream}
            highlightedSidebarKey={highlightedSidebarKey}
            sidebarCollapsed={preferences.sidebarCollapsed}
            isSettingsActive={showPreferences}
            isProfileActive={Boolean(profileHandle)}
            isDesignSystemActive={import.meta.env.DEV && showDesignSystem}
            isHelpActive={showHelp}
            onSelectStream={(target) => navigateToStream(target)}
            onExpandSidebar={() => updatePrefs({ sidebarCollapsed: false })}
            onOpenAddFeed={sidebarProps.onOpenAddFeed}
            onOpenRules={sidebarProps.onOpenRules}
            onOpenPreferences={sidebarProps.onOpenPreferences}
            onOpenProfile={() => {
              if (user.handle) openProfilePage(user.handle);
              else openSettingsPage('/settings/account');
            }}
            onOpenShortcuts={() => setShowShortcuts(true)}
            onOpenPricing={openPricingPage}
            onOpenAdmin={openAdminPage}
            onOpenDesignSystem={import.meta.env.DEV ? () => openDesignSystemPage('/design-system') : undefined}
            onLogout={sidebarProps.onLogout}
          />
        )}

        {/* Mobile slide-over drawer sidebar */}
        {isMobile && mobileSidebarOpen && (
          <div
            className="fixed inset-0 z-40 flex bg-black/50 modal-backdrop-enter"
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

        {/* Inner rounded workspace container (transparent so full-window gradient shines through translucent Sidebar) */}
        <div
          data-ui-region="Workspace Frame"
          data-ui-group="shell"
          className="flex-1 flex min-w-0 min-h-0 overflow-hidden md:mr-1.5 md:mb-1.5 md:rounded-[8px] md:border"
          style={{
            backgroundColor: 'transparent',
            borderColor: 'var(--shell-workspace-border)',
          }}
        >
          {showPreferences ? (
            <Suspense fallback={<PageSuspenseFallback />}>
              <SettingsPage
                user={user}
                isDemoMode={demoMode}
                preferences={preferences}
                sidebar={sidebar}
                sidebarCollapsed={preferences.sidebarCollapsed}
                devPlanSwitchEnabled={devPlanSwitchEnabled}
                offlineCachedCount={offlineCachedCount}
                offlinePendingCount={offlinePendingCount}
                offlineLastSyncedAt={offlineLastSyncedAt}
                syncingOffline={syncingOffline}
                onSyncOffline={() => void syncOfflineBundle(true)}
                onClearOfflineCache={async () => {
                  await clearOfflineCache();
                  setOfflineCachedCount(0);
                  setOfflinePendingCount(0);
                  setOfflineLastSyncedAt(null);
                  pushToast('Offline cache cleared');
                }}
                onUpdatePreferences={updatePrefs}
                onSidebarUpdated={(nextSidebar) => setSidebar(nextSidebar)}
                onOpenAddFeed={sidebarProps.onOpenAddFeed}
                onOpenFeed={(feedId) => {
                  closeStandaloneToReader();
                  navigateToStream({ type: 'feed', id: feedId });
                }}
                onUserUpdated={(nextUser) => setUser(nextUser)}
                onSwitchDevPlan={handleSwitchDevPlan}
                onOpenPricing={openPricingPage}
                onOpenPublicProfile={openProfilePage}
                onLogout={async () => {
                  setShowPreferences(false);
                  if (demoMode) {
                    exitDemoMode('home');
                    return;
                  }
                  await clearOfflineCache();
                  await api.logout();
                  setUser(null);
                  setSidebar(EMPTY_SIDEBAR);
                  setArticles([]);
                  setSidebarLoaded(false);
                  setOfflineCachedCount(0);
                  setOfflinePendingCount(0);
                  setOfflineLastSyncedAt(null);
                  setShowMarketingHome(false);
                  setShowAuthScreen(false);
                  window.history.replaceState(null, '', '/');
                }}
                onAccountDeleted={async () => {
                  setShowPreferences(false);
                  await clearOfflineCache();
                  setUser(null);
                  setSidebar(EMPTY_SIDEBAR);
                  setArticles([]);
                  setSidebarLoaded(false);
                  setOfflineCachedCount(0);
                  setOfflinePendingCount(0);
                  setOfflineLastSyncedAt(null);
                  setShowMarketingHome(false);
                  setShowAuthScreen(false);
                  window.history.replaceState(null, '', '/');
                  pushToast('Your account has been permanently deleted');
                }}
                onBackToReader={closeStandaloneToReader}
                onToast={pushToast}
              />
            </Suspense>
          ) : showHelp ? (
            <Suspense fallback={<PageSuspenseFallback />}>
              <HelpPage
                user={user}
                embedded
                sidebarCollapsed={preferences.sidebarCollapsed}
                onBack={closeStandaloneToReader}
                onOpenPricing={openPricingPage}
                onOpenLegal={openLegalPage}
                onOpenSettings={(path) => openSettingsPage(path)}
              />
            </Suspense>
          ) : import.meta.env.DEV && showDesignSystem && DesignSystemPage ? (
            <Suspense fallback={<PageSuspenseFallback />}>
              <DesignSystemPage
                preferences={preferences}
                sidebarCollapsed={preferences.sidebarCollapsed}
                onUpdatePreferences={updatePrefs}
                onBackToReader={closeStandaloneToReader}
                onToast={pushToast}
              />
            </Suspense>
          ) : (
            <>
              {/* Desktop persistent sidebar with smooth slide-collapse motion */}
              {!isMobile && (
                <div
                  className="sidebar-collapse-shell"
                  data-collapsed={preferences.sidebarCollapsed ? 'true' : 'false'}
                  aria-hidden={preferences.sidebarCollapsed || undefined}
                  inert={preferences.sidebarCollapsed || undefined}
                >
                  <div className="sidebar-collapse-inner">
                    <Sidebar {...sidebarProps} />
                  </div>
                </div>
              )}

              {profileHandle ? (
                <Suspense fallback={<PageSuspenseFallback />}>
                  <ProfilePage
                    key={`profile-${profileHandle}`}
                    handle={profileHandle}
                    viewer={user}
                    embedded
                    subscribedFeedUrls={subscribedFeedUrls}
                    onFollowFeed={async (feedUrl: string, feedId: string) => {
                      try {
                        const res = await api.subscribeFeed({ url: feedUrl });
                        setSidebar(res.sidebar);
                        telemetry.trackSubscribe(res.feedId || feedId, 'suggestions');
                        pushToast(`Subscribed to ${res.title} (${res.newArticlesCount} new articles)`);
                        return true;
                      } catch (err) {
                        pushToast(err instanceof Error ? err.message : 'Failed to subscribe');
                        return false;
                      }
                    }}
                    onBackToReader={closeStandaloneToReader}
                    onOpenSettingsAccount={() => openSettingsPage('/settings/account')}
                    onGoToHome={() => openHomePage(true)}
                    onGoToAuth={openAuthPage}
                  />
                </Suspense>
              ) : (
                <div
                  className="flex-1 flex flex-col min-w-0 h-full overflow-hidden"
                  style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
                >
                  <TopBar
                  streamTitle={streamTitle}
                  streamIcon={streamIcon}
                  newsletterAddress={
                    activeFeedSubscription?.kind === 'newsletter'
                      ? activeFeedSubscription.newsletterAddress ?? null
                      : null
                  }
                  onCopyNewsletterAddress={
                    activeFeedSubscription?.newsletterAddress
                      ? () => {
                          void navigator.clipboard
                            .writeText(activeFeedSubscription.newsletterAddress!)
                            .then(() =>
                              pushToast(`Copied ${activeFeedSubscription.newsletterAddress}`)
                            )
                            .catch(() => pushToast('Could not copy newsletter address'));
                        }
                      : undefined
                  }
                  unreadCount={streamUnread}
                  viewMode={effectiveViewMode}
                  filterMode={preferences.filterMode}
                  sortOrder={preferences.sortOrder}
                  refreshing={refreshing}
                  isDashboard={activeStream.type === 'dashboard'}
                  onChangeView={(mode) => void handleChangeViewMode(mode)}
                  onChangeFilter={(filter) => updatePrefs({ filterMode: filter })}
                  onToggleSort={() => {
                    const next = preferences.sortOrder === 'newest' ? 'oldest' : 'newest';
                    updatePrefs({ sortOrder: next });
                    pushToast(next === 'newest' ? 'Sort: Newest first' : 'Sort: Oldest first');
                  }}
                  feedAlwaysExtract={
                    activeFeedSubscription && activeFeedSubscription.kind !== 'newsletter'
                      ? activeFeedSubscription.alwaysExtract
                      : null
                  }
                  onToggleFeedAlwaysExtract={
                    activeFeedSubscription && activeFeedSubscription.kind !== 'newsletter'
                      ? () => void toggleFeedAlwaysExtract(activeFeedSubscription.feedId)
                      : undefined
                  }
                  onRefresh={() => void handleRefresh()}
                  onMarkAllRead={() => void handleMarkAllRead()}
                />

        {demoMode && (
          <div
            data-ui-region="Status Banner"
            data-ui-group="stream"
            className="px-3 sm:px-4 py-1.5 border-b flex flex-wrap items-center justify-between gap-2 text-xs shrink-0"
            style={{
              backgroundColor: 'var(--accent-subtle)',
              borderColor: 'var(--border)',
              color: 'var(--text-primary)',
            }}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
              <span className="truncate">
                <strong>Interactive Demo</strong> · Local copy only — changes reset on reload
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => void resetDemoMode()}
                className="touch-action-btn inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium hover:bg-[var(--bg-hover)] cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-secondary)',
                }}
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </button>
              <button
                type="button"
                onClick={() => exitDemoMode('signup')}
                className="touch-action-btn px-2.5 py-1 rounded text-[11px] font-medium text-white cursor-pointer hover:opacity-90"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                Create free account
              </button>
              <button
                type="button"
                onClick={() => exitDemoMode('home')}
                className="touch-action-btn px-2 py-1 rounded text-[11px] font-medium hover:bg-[var(--bg-hover)] cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                Exit
              </button>
            </div>
          </div>
        )}

        {!isOnline && !demoMode && (
          <div
            data-ui-region="Status Banner"
            data-ui-group="stream"
            className="px-3 sm:px-4 py-1.5 border-b flex items-center justify-between gap-2 text-xs shrink-0"
            style={{
              backgroundColor: 'var(--bg-chrome)',
              borderColor: 'var(--border)',
              color: 'var(--text-secondary)',
            }}
          >
            <div className="flex items-center gap-2 min-w-0">
              <WifiOff className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--star)' }} />
              <span className="truncate">
                {canUseOffline
                  ? 'Offline · Showing cached articles'
                  : 'Offline · Reconnect to continue (offline reading is a Plus & Pro feature)'}
              </span>
            </div>
            {offlinePendingCount > 0 && (
              <span
                className="px-1.5 py-0.5 rounded text-[11px] font-medium tabular-nums shrink-0"
                style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}
              >
                {offlinePendingCount} queued
              </span>
            )}
          </div>
        )}

        {/* Main reading area */}
        <main
          ref={mainScrollRef}
          data-ui-region="Reading Canvas"
          data-ui-group="stream"
          style={{ overflowAnchor: 'none' }}
          className={`flex-1 min-h-0 ${
            activeStream.type !== 'dashboard' && renderedViewMode === 'column'
              ? 'overflow-hidden'
              : 'overflow-y-auto'
          }`}
        >
          {activeStream.type === 'dashboard' ? (
            <div key="view-dashboard" className="view-transition-enter">
              <Suspense
                fallback={
                  <div className="py-20 flex justify-center" style={{ color: 'var(--text-muted)' }}>
                    <Loader2 className="w-5 h-5 animate-spin" />
                  </div>
                }
              >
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
              </Suspense>
            </div>
          ) : showLoadingSpinner ? (
            <div
              key="view-loading"
              className="py-20 flex items-center justify-center gap-2 text-sm"
              style={{ color: 'var(--text-muted)' }}
            >
              <Loader2 className="w-4 h-4 animate-spin" />
              Loading articles…
            </div>
          ) : (
            <div
              key="view-stream"
              className={`view-transition-enter ${renderedViewMode === 'column' ? 'h-full' : ''}`}
            >
              {articles.length === 0 ? (
                activeFeedSubscription?.kind === 'newsletter' && !searchQuery ? (
                  <div className="py-16 px-6 text-center max-w-lg mx-auto">
                    <Mail className="w-10 h-10 mx-auto mb-3 opacity-40" style={{ color: 'var(--accent)' }} />
                    <div className="text-base font-medium">
                      {preferences.filterMode === 'unread'
                        ? 'No unread newsletter issues'
                        : 'Waiting for your first newsletter issue'}
                    </div>
                    <p className="text-xs mt-1.5 leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                      {activeFeedSubscription.newsletterPaused
                        ? 'Deliveries to this address are currently paused. Resume it in Settings → Newsletters to receive new issues.'
                        : 'Subscribe to any email newsletter using this dedicated address and every issue will arrive straight in this feed.'}
                    </p>
                    {activeFeedSubscription.newsletterAddress && (
                      <div
                        className="mt-4 flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-left"
                        style={{
                          backgroundColor: 'var(--bg-chrome)',
                          borderColor: 'var(--border-strong)',
                        }}
                      >
                        <code
                          className="text-xs font-mono truncate select-all"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {activeFeedSubscription.newsletterAddress}
                        </code>
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard
                              .writeText(activeFeedSubscription.newsletterAddress!)
                              .then(() =>
                                pushToast(`Copied ${activeFeedSubscription.newsletterAddress}`)
                              )
                              .catch(() => pushToast('Could not copy address'));
                          }}
                          className="touch-action-btn px-2.5 py-1 rounded text-xs font-medium inline-flex items-center gap-1 shrink-0 cursor-pointer hover:bg-[var(--bg-hover)]"
                          style={{
                            backgroundColor: 'var(--bg-canvas)',
                            color: 'var(--accent)',
                          }}
                        >
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy</span>
                        </button>
                      </div>
                    )}
                    <div className="mt-5 flex flex-wrap justify-center gap-2">
                      {preferences.filterMode === 'unread' && (
                        <button
                          type="button"
                          onClick={() => updatePrefs({ filterMode: 'all' })}
                          className="px-3.5 py-1.5 rounded-md border text-xs font-medium hover:bg-[var(--bg-hover)] cursor-pointer"
                          style={{ borderColor: 'var(--border-strong)' }}
                        >
                          Show all issues
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openSettingsPage('/settings/newsletters')}
                        className="px-3.5 py-1.5 rounded-md text-xs font-medium text-white cursor-pointer hover:opacity-90"
                        style={{ backgroundColor: 'var(--accent)' }}
                      >
                        Manage newsletters
                      </button>
                    </div>
                  </div>
                ) : (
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
                )
              ) : renderedViewMode === 'list' ? (
                <ListView {...commonViewProps} />
              ) : renderedViewMode === 'expanded' ? (
                <ExpandedView {...commonViewProps} />
              ) : renderedViewMode === 'column' ? (
                <ColumnView {...commonViewProps} />
              ) : renderedViewMode === 'card' ? (
                <CardView {...commonViewProps} />
              ) : (
                <MagazineView {...commonViewProps} />
              )}
            </div>
          )}
        </main>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Article Reader Overlay Modal (for Card, Magazine, & Dashboard) */}
      <Suspense fallback={null}>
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
            setShowPreferences(false);
            setProfileHandle(null);
            if (activeStream.type === 'dashboard' || activeStream.type === 'saved_search') {
              setActiveStream({ type: 'all' });
            }
            setSearchQuery(q);
          }}
          onSearchAllArticles={(q) => {
            setShowPreferences(false);
            setProfileHandle(null);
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
          onOpenPreferences={() => openSettingsPage('/settings')}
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
      </Suspense>

      {/* Mark All Read confirmation modal (>20 unread articles) */}
      {pendingMarkAllConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50"
          onClick={() => setPendingMarkAllConfirm(null)}
        >
          <div
            data-ui-region="Confirm Dialog"
            data-ui-group="overlay"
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

              <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingMarkAllConfirm(null)}
                  className="touch-action-btn px-3.5 py-2 rounded-md border text-xs font-medium hover:bg-[var(--bg-hover)] cursor-pointer"
                  style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
                >
                  Cancel
                </button>
                {pendingMarkAllConfirm.olderThan30dCount !== null &&
                  pendingMarkAllConfirm.olderThan30dCount > 0 &&
                  pendingMarkAllConfirm.olderThan30dCutoffMs !== null && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = pendingMarkAllConfirm;
                        setPendingMarkAllConfirm(null);
                        void executeMarkAllRead(
                          target.stream,
                          target.title,
                          target.olderThan30dCutoffMs ?? undefined
                        );
                      }}
                      className="touch-action-btn px-3.5 py-2 rounded-md border text-xs font-medium hover:bg-[var(--bg-hover)] cursor-pointer"
                      style={{
                        borderColor: 'var(--accent)',
                        color: 'var(--accent)',
                        backgroundColor: 'var(--accent-subtle)',
                      }}
                    >
                      Older than 30d ({pendingMarkAllConfirm.olderThan30dCount.toLocaleString()})
                    </button>
                  )}
                <button
                  type="button"
                  autoFocus
                  onClick={() => {
                    const target = pendingMarkAllConfirm;
                    setPendingMarkAllConfirm(null);
                    void executeMarkAllRead(target.stream, target.title);
                  }}
                  className="touch-action-btn px-3.5 py-2 rounded-md text-xs font-medium text-white cursor-pointer hover:opacity-90"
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
