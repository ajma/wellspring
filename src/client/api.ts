import type {
  AdminAuditLogEntry,
  AdminAuditNote,
  AdminOverview,
  AdminUserRow,
  SupportInboxResponse,
  SupportMessageItem,
  SupportTicketDetail,
  SupportTicketStatus,
} from '../shared/admin';
import type { AdminConfigItem } from '../shared/config';
import type { AdminCostsReport } from '../shared/costs';
import { DemoReadOnlyError, type DemoStore } from './utils/demo-store';
import type {
  AdminTelemetryOverview,
  FeedSuggestion,
  PopularArticle,
  PopularWindow,
  TelemetryEventInput,
} from '../shared/telemetry';
import type {
  Article,
  FilterMode,
  NewsletterInbox,
  PlanLimits,
  PlanLimitType,
  PlanStatus,
  PlanTier,
  PlanUsage,
  PublicUserProfile,
  Rule,
  RuleActions,
  RuleCondition,
  SavedSearch,
  SidebarSnapshot,
  SortOrder,
  StreamTarget,
  Tag,
  User,
  UserPreferences,
  ViewMode,
} from '../shared/types';

export type MarkAllReadUndoPayload =
  | {
      kind: 'watermarks';
      watermarks: Array<{ subscriptionId: string; markedAllReadAt: number | null }>;
      restoreUnreadIds: string[];
    }
  | {
      kind: 'articles';
      restoreUnreadIds: string[];
    };

export class ApiError extends Error {
  status: number;
  code?: string;
  limitType?: PlanLimitType;
  requiredPlan?: 'plus' | 'pro';

  constructor(
    message: string,
    status: number,
    meta?: { code?: string; limitType?: PlanLimitType; requiredPlan?: 'plus' | 'pro' }
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = meta?.code;
    this.limitType = meta?.limitType;
    this.requiredPlan = meta?.requiredPlan;
  }
}

export function isPlanLimitError(err: unknown): err is ApiError {
  return err instanceof ApiError && err.code === 'PLAN_LIMIT_REACHED';
}

export function isNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (err instanceof ApiError) return false;
  if (err instanceof TypeError) return true;
  return false;
}

let activeDemoStore: DemoStore | null = null;

export function setActiveDemoStore(store: DemoStore | null): void {
  activeDemoStore = store;
}

export function isDemoModeActive(): boolean {
  return activeDemoStore !== null;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  if (activeDemoStore) {
    try {
      return await activeDemoStore.handleRequest<T>(path, init);
    } catch (err) {
      if (err instanceof DemoReadOnlyError) {
        throw new ApiError(err.message, err.status);
      }
      throw err;
    }
  }
  const res = await fetch(path, {
    credentials: 'same-origin',
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    code?: string;
    limitType?: PlanLimitType;
    requiredPlan?: 'plus' | 'pro';
  };
  if (!res.ok) {
    const errMsg = data.error || `Request failed (${res.status})`;
    throw new ApiError(errMsg, res.status, {
      code: data.code,
      limitType: data.limitType,
      requiredPlan: data.requiredPlan,
    });
  }
  return data as T;
}

export const api = {
  // Auth
  authConfig: () =>
    request<{ publicSignupsEnabled: boolean; turnstileSiteKey: string | null; supportEmail: string }>(
      '/api/auth/config'
    ),
  me: () => request<{ user: User | null; devPlanSwitchEnabled?: boolean }>('/api/auth/me'),
  login: (email: string, password: string) =>
    request<{ user: User; devPlanSwitchEnabled?: boolean }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  register: (email: string, username: string, password: string, turnstileToken?: string | null) =>
    request<{ user: User; devPlanSwitchEnabled?: boolean }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        email,
        username,
        password,
        ...(turnstileToken ? { turnstileToken } : {}),
      }),
    }),
  forgotPassword: (email: string) =>
    request<{ ok: boolean; message: string }>('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  resetPassword: (token: string, newPassword: string) =>
    request<{ ok: boolean; user: User; devPlanSwitchEnabled?: boolean }>('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ token, newPassword }),
    }),
  deleteAccount: (password: string, confirmText: string) =>
    request<{ ok: boolean }>('/api/auth/account', {
      method: 'DELETE',
      body: JSON.stringify({ password, confirmText }),
    }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  getUsage: () =>
    request<{
      plan: PlanTier;
      planStatus: PlanStatus;
      planExpiresAt: number | null;
      limits: PlanLimits;
      usage: PlanUsage;
    }>('/api/auth/usage'),
  setDevPlan: (plan: PlanTier) =>
    request<{ user: User; limits: PlanLimits; usage: PlanUsage }>('/api/auth/dev-plan', {
      method: 'PATCH',
      body: JSON.stringify({ plan }),
    }),
  updatePreferences: (patch: Partial<UserPreferences>) =>
    request<{ preferences: UserPreferences }>('/api/auth/preferences', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  updateProfile: (payload: { username?: string; email?: string; currentPassword?: string }) =>
    request<{ user: User; feverReset: boolean }>('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  updatePublicProfile: (payload: {
    handle?: string | null;
    bio?: string | null;
    profilePublic?: boolean;
    profileShowBlogroll?: boolean;
    profileShowStarred?: boolean;
    profileShowStats?: boolean;
  }) =>
    request<{ user: User }>('/api/auth/public-profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  getPublicProfile: (handle: string) =>
    request<{ profile: PublicUserProfile }>(`/api/u/${encodeURIComponent(handle)}`),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ ok: boolean }>('/api/auth/password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),
  getFeverConfig: () =>
    request<{
      enabled: boolean;
      allowed: boolean;
      endpointUrl: string;
      greaderEndpointUrl?: string;
      email: string;
    }>('/api/auth/fever'),
  enableFeverSync: (password?: string) =>
    request<{
      enabled: boolean;
      allowed: boolean;
      endpointUrl: string;
      greaderEndpointUrl?: string;
      email: string;
      password: string;
    }>('/api/auth/fever', {
      method: 'POST',
      body: JSON.stringify(password ? { password } : {}),
    }),
  disableFeverSync: () =>
    request<{ enabled: boolean }>('/api/auth/fever', {
      method: 'DELETE',
    }),

  // Newsletter-to-RSS Inbox
  getNewsletters: () =>
    request<{
      allowed: boolean;
      domain: string;
      inboxes: NewsletterInbox[];
      devSimulateEnabled?: boolean;
    }>('/api/newsletters'),
  createNewsletter: (payload: {
    label: string;
    folderId?: string | null;
    newFolderName?: string | null;
  }) =>
    request<{ inbox: NewsletterInbox; sidebar: SidebarSnapshot }>('/api/newsletters', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateNewsletter: (
    id: string,
    payload: { label?: string; folderId?: string | null; paused?: boolean }
  ) =>
    request<{ inbox: NewsletterInbox | null; sidebar: SidebarSnapshot }>(
      `/api/newsletters/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    ),
  rotateNewsletter: (id: string) =>
    request<{ inbox: NewsletterInbox | null; sidebar: SidebarSnapshot }>(
      `/api/newsletters/${encodeURIComponent(id)}/rotate`,
      { method: 'POST' }
    ),
  sendTestNewsletter: (
    id: string,
    payload?: { fromName?: string; fromEmail?: string; subject?: string; html?: string; text?: string }
  ) =>
    request<{
      ok: boolean;
      articleId: string | null;
      title: string | null;
      inbox: NewsletterInbox | null;
      sidebar: SidebarSnapshot;
    }>(`/api/newsletters/${encodeURIComponent(id)}/test`, {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    }),
  deleteNewsletter: (id: string) =>
    request<{ ok: boolean; sidebar: SidebarSnapshot }>(
      `/api/newsletters/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),

  // Sidebar & Feeds
  getSidebar: () => request<SidebarSnapshot>('/api/sidebar'),
  subscribeFeed: (payload: { url: string; folderId?: string | null; newFolderName?: string | null; customTitle?: string | null }) =>
    request<{ subscriptionId: string; feedId: string; title: string; newArticlesCount: number; sidebar: SidebarSnapshot }>(
      '/api/feeds/subscribe',
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  subscribeStarterPack: (urls?: string[]) =>
    request<{ results: Array<{ title: string; ok: boolean; error?: string }>; sidebar: SidebarSnapshot }>(
      '/api/feeds/starter-pack',
      { method: 'POST', body: JSON.stringify({ urls }) }
    ),
  refreshFeed: (feedId: string) =>
    request<{
      result: {
        newArticlesCount: number;
        notModified?: boolean;
        skippedFresh?: boolean;
        lastFetchedAt?: number;
        nextRefreshAt?: number;
        error?: string;
      };
      sidebar: SidebarSnapshot;
    }>(`/api/feeds/${feedId}/refresh`, { method: 'POST' }),
  refreshAll: (options?: {
    folderId?: string | null;
    onlyUnfetched?: boolean;
    batchSize?: number;
    excludeIds?: string[];
  }) =>
    request<{
      refreshedCount: number;
      refreshedFeedIds: string[];
      remainingInScope: number;
      remainingUnfetched: number;
      totalNew: number;
      errors: Array<{ title: string; error: string }>;
      cooldownMs?: number;
      sidebar: SidebarSnapshot;
    }>('/api/feeds/refresh-all', {
      method: 'POST',
      body: JSON.stringify({
        folderId: options?.folderId || null,
        onlyUnfetched: options?.onlyUnfetched ?? false,
        batchSize: options?.batchSize ?? 15,
        excludeIds: options?.excludeIds ?? [],
      }),
    }),
  updateSubscription: (
    subId: string,
    patch: {
      customTitle?: string | null;
      folderId?: string | null;
      viewMode?: ViewMode | null;
      alwaysExtract?: boolean;
    }
  ) =>
    request<{ sidebar: SidebarSnapshot }>(`/api/subscriptions/${subId}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  reorderSubscriptions: (items: Array<{ id: string; folderId: string | null; sortOrder: number }>) =>
    request<{ sidebar: SidebarSnapshot }>('/api/subscriptions/reorder', {
      method: 'POST',
      body: JSON.stringify({ items }),
    }),
  deleteSubscription: (subId: string) =>
    request<{ sidebar: SidebarSnapshot }>(`/api/subscriptions/${subId}`, { method: 'DELETE' }),

  // Folders
  createFolder: (name: string, icon?: string | null) =>
    request<{ id: string; sidebar: SidebarSnapshot }>('/api/folders', {
      method: 'POST',
      body: JSON.stringify({ name, icon: icon ?? null }),
    }),
  reorderFolders: (folderIds: string[]) =>
    request<{ sidebar: SidebarSnapshot }>('/api/folders/reorder', {
      method: 'POST',
      body: JSON.stringify({ folderIds }),
    }),
  updateFolder: (
    folderId: string,
    patch: { name?: string; icon?: string | null; collapsed?: boolean; viewMode?: ViewMode | null }
  ) =>
    request<{ sidebar: SidebarSnapshot }>(`/api/folders/${folderId}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteFolder: (folderId: string) =>
    request<{ sidebar: SidebarSnapshot }>(`/api/folders/${folderId}`, { method: 'DELETE' }),

  // OPML
  importOpml: (opmlXml: string) =>
    request<{
      imported: number;
      skippedByPlanLimit?: number;
      fetchedNow: number;
      remainingUnfetched: number;
      sidebar: SidebarSnapshot;
    }>('/api/opml/import', {
      method: 'POST',
      body: JSON.stringify({ opmlXml }),
    }),

  // Articles
  getArticles: (params: {
    stream: StreamTarget;
    filter: FilterMode;
    sort: SortOrder;
    q?: string;
    limit?: number;
    cursor?: string | null;
    offset?: number;
    includeContent?: boolean;
  }) => {
    const sp = new URLSearchParams();
    sp.set('streamType', params.stream.type);
    if ('id' in params.stream) sp.set('streamId', params.stream.id);
    sp.set('filter', params.filter);
    sp.set('sort', params.sort);
    if (params.q) sp.set('q', params.q);
    if (params.limit) sp.set('limit', String(params.limit));
    if (params.cursor) sp.set('cursor', params.cursor);
    else if (params.offset) sp.set('offset', String(params.offset));
    if (params.includeContent === false) sp.set('includeContent', '0');
    return request<{ articles: Article[]; hasMore: boolean; nextCursor: string | null }>(
      `/api/articles?${sp.toString()}`
    );
  },
  getArticleById: (articleId: string) =>
    request<{ article: Article }>(`/api/articles/${encodeURIComponent(articleId)}`),
  getOfflineBundle: () =>
    request<{ articles: Article[]; syncedAt: number }>('/api/articles/offline-bundle'),
  setArticleRead: (articleId: string, isRead: boolean, clientUpdatedAt?: number) =>
    request<{ ok: boolean; isRead: boolean; skippedStale?: boolean }>(`/api/articles/${articleId}/read`, {
      method: 'POST',
      body: JSON.stringify({ isRead, ...(clientUpdatedAt ? { clientUpdatedAt } : {}) }),
    }),
  setArticleStarred: (articleId: string, isStarred: boolean, clientUpdatedAt?: number) =>
    request<{ ok: boolean; isStarred: boolean; skippedStale?: boolean }>(`/api/articles/${articleId}/star`, {
      method: 'POST',
      body: JSON.stringify({ isStarred, ...(clientUpdatedAt ? { clientUpdatedAt } : {}) }),
    }),
  setArticleReadLater: (articleId: string, isReadLater: boolean, clientUpdatedAt?: number) =>
    request<{ ok: boolean; isReadLater: boolean; skippedStale?: boolean }>(`/api/articles/${articleId}/read-later`, {
      method: 'POST',
      body: JSON.stringify({ isReadLater, ...(clientUpdatedAt ? { clientUpdatedAt } : {}) }),
    }),
  markBatchRead: (articleIds: string[], isRead = true, clientUpdatedAt?: number) =>
    request<{ ok: boolean; updated: number }>('/api/articles/mark-batch-read', {
      method: 'POST',
      body: JSON.stringify({ articleIds, isRead, ...(clientUpdatedAt ? { clientUpdatedAt } : {}) }),
    }),
  markAllRead: (stream: StreamTarget, olderThanMs?: number, clientUpdatedAt?: number) =>
    request<{ ok: boolean; undo?: MarkAllReadUndoPayload }>('/api/articles/mark-all-read', {
      method: 'POST',
      body: JSON.stringify({
        streamType: stream.type,
        streamId: 'id' in stream ? stream.id : undefined,
        ...(olderThanMs ? { olderThanMs } : {}),
        ...(clientUpdatedAt ? { clientUpdatedAt } : {}),
      }),
    }),
  getUnreadOlderCount: (stream: StreamTarget, olderThanMs?: number) => {
    const sp = new URLSearchParams();
    sp.set('streamType', stream.type);
    if ('id' in stream) sp.set('streamId', stream.id);
    if (olderThanMs) sp.set('olderThanMs', String(olderThanMs));
    return request<{ count: number; cutoffMs: number }>(
      `/api/articles/unread-older-count?${sp.toString()}`
    );
  },
  undoMarkAllRead: (undo: MarkAllReadUndoPayload) =>
    request<{ ok: boolean; restoredStatements: number }>('/api/articles/undo-mark-all-read', {
      method: 'POST',
      body: JSON.stringify({ undo }),
    }),
  toggleArticleTag: (articleId: string, tagId: string, action: 'add' | 'remove') =>
    request<{ tags: Array<{ id: string; name: string; color: string }> }>(`/api/articles/${articleId}/tags`, {
      method: 'POST',
      body: JSON.stringify({ tagId, action }),
    }),
  extractArticle: (articleId: string, force = false) =>
    request<{
      fullContentHtml: string;
      cached: boolean;
      extractionsToday?: number;
      maxExtractionsPerDay?: number | null;
    }>(
      `/api/articles/${articleId}/extract${force ? '?force=1' : ''}`,
      { method: 'POST' }
    ),

  // Tags
  createTag: (name: string, color?: string) =>
    request<{ tag: Tag; sidebar: SidebarSnapshot }>('/api/tags', {
      method: 'POST',
      body: JSON.stringify({ name, color }),
    }),
  updateTag: (tagId: string, patch: { name?: string; color?: string; viewMode?: ViewMode | null }) =>
    request<{ sidebar: SidebarSnapshot }>(`/api/tags/${tagId}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteTag: (tagId: string) =>
    request<{ sidebar: SidebarSnapshot }>(`/api/tags/${tagId}`, { method: 'DELETE' }),

  // Saved Searches / Smart Streams
  createSavedSearch: (name: string, query: string) =>
    request<{ savedSearch: SavedSearch | null; sidebar: SidebarSnapshot }>('/api/saved-searches', {
      method: 'POST',
      body: JSON.stringify({ name, query }),
    }),
  updateSavedSearch: (
    id: string,
    patch: { name?: string; query?: string; viewMode?: ViewMode | null }
  ) =>
    request<{ sidebar: SidebarSnapshot }>(`/api/saved-searches/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteSavedSearch: (id: string) =>
    request<{ sidebar: SidebarSnapshot }>(`/api/saved-searches/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Rules
  getRules: () => request<{ rules: Rule[] }>('/api/rules'),
  createRule: (payload: {
    name: string;
    enabled?: boolean;
    scopeType: 'all' | 'folder' | 'feed';
    scopeId?: string | null;
    matchMode: 'all' | 'any';
    conditions: RuleCondition[];
    actions: RuleActions;
  }) =>
    request<{ rule: Rule }>('/api/rules', { method: 'POST', body: JSON.stringify(payload) }),
  updateRule: (
    ruleId: string,
    patch: Partial<{
      name: string;
      enabled: boolean;
      scopeType: 'all' | 'folder' | 'feed';
      scopeId: string | null;
      matchMode: 'all' | 'any';
      conditions: RuleCondition[];
      actions: RuleActions;
    }>
  ) =>
    request<{ rule: Rule }>(`/api/rules/${ruleId}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  deleteRule: (ruleId: string) => request<{ ok: boolean }>(`/api/rules/${ruleId}`, { method: 'DELETE' }),
  runRules: () =>
    request<{ evaluated: number; matched: number; sidebar: SidebarSnapshot }>('/api/rules/run', {
      method: 'POST',
    }),

  // Admin
  getAdminOverview: () => request<AdminOverview>('/api/admin/overview'),
  getAdminUsers: (params?: { q?: string; plan?: string }) => {
    const sp = new URLSearchParams();
    if (params?.q) sp.set('q', params.q);
    if (params?.plan) sp.set('plan', params.plan);
    const qs = sp.toString();
    return request<{ users: AdminUserRow[] }>(`/api/admin/users${qs ? `?${qs}` : ''}`);
  },
  updateAdminUser: (
    userId: string,
    patch: {
      plan?: PlanTier;
      planStatus?: PlanStatus;
      isAdmin?: boolean;
      discountPercent?: number;
      justification?: string;
    }
  ) =>
    request<{ ok: boolean }>(`/api/admin/users/${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  revokeAdminUserSessions: (userId: string) =>
    request<{ ok: boolean }>(`/api/admin/users/${encodeURIComponent(userId)}/revoke-sessions`, {
      method: 'POST',
    }),
  deleteAdminUser: (userId: string) =>
    request<{ ok: boolean }>(`/api/admin/users/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
    }),
  adminRefreshFeed: (feedId: string) =>
    request<{ result: { feedId: string; title: string; newArticlesCount: number; error?: string } }>(
      `/api/admin/feeds/${encodeURIComponent(feedId)}/refresh`,
      { method: 'POST' }
    ),
  adminRunCron: () => request<{ ok: boolean }>('/api/admin/maintenance/cron', { method: 'POST' }),
  adminPruneSessions: () =>
    request<{ ok: boolean }>('/api/admin/maintenance/sessions', { method: 'POST' }),
  getAdminTelemetry: () => request<AdminTelemetryOverview>('/api/admin/telemetry'),
  getAdminCosts: () => request<AdminCostsReport>('/api/admin/costs'),
  getAdminAuditLogs: (params?: { q?: string; targetType?: string; limit?: number }) => {
    const sp = new URLSearchParams();
    if (params?.q) sp.set('q', params.q);
    if (params?.targetType) sp.set('targetType', params.targetType);
    if (params?.limit) sp.set('limit', String(params.limit));
    const qs = sp.toString();
    return request<{ entries: AdminAuditLogEntry[] }>(`/api/admin/audit${qs ? `?${qs}` : ''}`);
  },
  addAdminAuditNote: (auditLogId: string, note: string) =>
    request<{ note: AdminAuditNote }>(`/api/admin/audit/${encodeURIComponent(auditLogId)}/notes`, {
      method: 'POST',
      body: JSON.stringify({ note }),
    }),
  getAdminConfig: () => request<{ items: AdminConfigItem[] }>('/api/admin/config'),
  updateAdminConfig: (key: string, payload: { value?: boolean | number | string; reset?: boolean }) =>
    request<{ item: AdminConfigItem }>(`/api/admin/config/${encodeURIComponent(key)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  getAdminSupportTickets: (params?: { status?: SupportTicketStatus | 'all'; q?: string }) => {
    const sp = new URLSearchParams();
    if (params?.status) sp.set('status', params.status);
    if (params?.q) sp.set('q', params.q);
    const qs = sp.toString();
    return request<SupportInboxResponse>(`/api/admin/support${qs ? `?${qs}` : ''}`);
  },
  getAdminSupportTicket: (ticketId: string) =>
    request<SupportTicketDetail>(`/api/admin/support/${encodeURIComponent(ticketId)}`),
  replyAdminSupportTicket: (
    ticketId: string,
    payload: { bodyText: string; statusAfter?: SupportTicketStatus }
  ) =>
    request<{ message: SupportMessageItem; delivered: boolean; devLogged?: boolean; status: SupportTicketStatus }>(
      `/api/admin/support/${encodeURIComponent(ticketId)}/reply`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
  addAdminSupportNote: (ticketId: string, bodyText: string) =>
    request<{ message: SupportMessageItem }>(`/api/admin/support/${encodeURIComponent(ticketId)}/notes`, {
      method: 'POST',
      body: JSON.stringify({ bodyText }),
    }),
  updateAdminSupportTicket: (ticketId: string, status: SupportTicketStatus) =>
    request<{ ok: boolean; status: SupportTicketStatus }>(
      `/api/admin/support/${encodeURIComponent(ticketId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }
    ),
  simulateAdminSupportInbound: (payload: {
    fromEmail: string;
    fromName?: string;
    subject: string;
    bodyText: string;
    inReplyTo?: string;
  }) =>
    request<{ ticketId: string; ticketNumber: number; isNewTicket: boolean }>(
      '/api/admin/support/simulate',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  // Telemetry & Discover
  sendTelemetryEvents: (events: TelemetryEventInput[]) =>
    request<{ ok: boolean; recorded: number }>('/api/telemetry/events', {
      method: 'POST',
      body: JSON.stringify({ events }),
      keepalive: true,
    }),
  getPopularArticles: (window: PopularWindow = '7d', limit = 12) =>
    request<{ window: PopularWindow; articles: PopularArticle[] }>(
      `/api/discover/popular?window=${encodeURIComponent(window)}&limit=${limit}`
    ),
  getFeedSuggestions: (limit = 10) =>
    request<{ suggestions: FeedSuggestion[] }>(`/api/discover/suggestions?limit=${limit}`),
};
