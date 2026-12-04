import type { PlanStatus, PlanTier } from './plans';

export interface AdminFeedSummary {
  id: string;
  title: string;
  url: string;
  subscriberCount: number;
  articleCount: number;
  textBytes: number;
  lastFetchedAt: number | null;
  lastError: string | null;
  consecutiveUnchanged?: number;
  consecutiveErrors?: number;
  lastArticleAt?: number | null;
  nextFetchAt?: number | null;
}

export interface AdminOverview {
  generatedAt: number;
  users: {
    total: number;
    byPlan: Record<PlanTier, number>;
    admins: number;
    signups7d: number;
    signups30d: number;
    activeSessions: number;
  };
  feeds: {
    total: number;
    subscribed: number;
    failing: number;
    unfetched: number;
    unsubscribed: number;
    backedOff: number;
    dueNow: number;
  };
  articles: {
    total: number;
    last24h: number;
    last7d: number;
    extracted: number;
    textBytes: number;
    extractionsToday: number;
  };
  tables: {
    subscriptions: number;
    folders: number;
    tags: number;
    rules: number;
    userArticles: number;
    articleTags: number;
  };
  failingFeeds: AdminFeedSummary[];
  backedOffFeeds: AdminFeedSummary[];
  topFeedsByStorage: AdminFeedSummary[];
  topFeedsBySubscribers: AdminFeedSummary[];
}

export interface AdminUserRow {
  id: string;
  email: string;
  username: string;
  isAdmin: boolean;
  plan: PlanTier;
  planStatus: PlanStatus;
  planExpiresAt: number | null;
  discountPercent: number;
  createdAt: number;
  lastLoginAt: number | null;
  lastActiveAt: number | null;
  feedsCount: number;
  foldersCount: number;
  tagsCount: number;
  rulesCount: number;
  starredCount: number;
  activeSessions: number;
  extractionsToday: number;
}

export const PLAN_ANNUAL_PRICES_USD: Record<PlanTier, number> = {
  free: 0,
  plus: 48,
  pro: 89,
};

/** Clamps and rounds any input into a valid integer percentage [0, 100]. */
export function normalizeDiscountPercent(raw: unknown): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(100, Math.round(num)));
}

/** Computes effective annual price in USD after applying a 0-100% user discount. */
export function computeDiscountedAnnualPrice(plan: PlanTier, discountPercent: number): number {
  const base = PLAN_ANNUAL_PRICES_USD[plan] ?? 0;
  const pct = normalizeDiscountPercent(discountPercent);
  return Math.round(base * (1 - pct / 100) * 100) / 100;
}

export type AdminAuditTargetType = 'user' | 'feed' | 'system' | 'config' | 'support';

export type AdminAuditAction =
  | 'user.plan_updated'
  | 'user.discount_updated'
  | 'user.admin_updated'
  | 'user.updated'
  | 'user.sessions_revoked'
  | 'user.deleted'
  | 'feed.force_refreshed'
  | 'maintenance.cron_run'
  | 'maintenance.sessions_pruned'
  | 'config.updated'
  | 'config.reset'
  | 'support.replied'
  | 'support.status_updated'
  | 'support.note_added';

export type SupportTicketStatus = 'open' | 'pending' | 'closed';
export type SupportMessageDirection = 'inbound' | 'outbound' | 'note';

export interface SupportAttachment {
  filename: string;
  mimeType: string;
  size: number;
}

export interface SupportTicketSummary {
  id: string;
  ticketNumber: number;
  senderEmail: string;
  senderName: string | null;
  recipientEmail: string;
  subject: string;
  status: SupportTicketStatus;
  source: 'email' | 'web';
  matchedUserId: string | null;
  unreadCount: number;
  messageCount: number;
  lastMessagePreview: string | null;
  lastMessageAt: number;
  createdAt: number;
  updatedAt: number;
}

export interface SupportMessageItem {
  id: string;
  ticketId: string;
  direction: SupportMessageDirection;
  senderEmail: string;
  senderName: string | null;
  recipientEmail: string | null;
  subject: string | null;
  bodyText: string;
  emailMessageId: string | null;
  inReplyTo: string | null;
  attachments: SupportAttachment[];
  deliveryStatus: string | null;
  createdAt: number;
}

export interface SupportMatchedUser {
  id: string;
  email: string;
  username: string;
  plan: PlanTier;
  planStatus: PlanStatus;
  discountPercent: number;
  feedsCount: number;
  lastLoginAt: number | null;
  createdAt: number;
}

export interface SupportTicketDetail {
  ticket: SupportTicketSummary;
  messages: SupportMessageItem[];
  matchedUser: SupportMatchedUser | null;
}

export interface SupportInboxResponse {
  tickets: SupportTicketSummary[];
  counts: {
    open: number;
    pending: number;
    closed: number;
    unread: number;
  };
  supportEmail: string;
}

export const MAX_AUDIT_NOTE_LENGTH = 2000;

export interface AdminAuditNote {
  id: string;
  auditLogId: string;
  authorUserId: string;
  authorEmail: string;
  note: string;
  createdAt: number;
}

export interface AdminAuditLogEntry {
  id: string;
  actorUserId: string;
  actorEmail: string;
  action: AdminAuditAction | string;
  targetType: AdminAuditTargetType;
  targetId: string | null;
  targetLabel: string | null;
  summary: string;
  details: Record<string, unknown>;
  createdAt: number;
  notes: AdminAuditNote[];
}
