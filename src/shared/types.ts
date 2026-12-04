import type { PlanStatus, PlanTier } from './plans';

export type { PlanLimits, PlanLimitType, PlanStatus, PlanTier, PlanUsage } from './plans';
export {
  PLAN_LIMITS,
  getArchiveCutoffMs,
  getPlanLimits,
  getRecommendedUpgradePlan,
  getUtcDateKey,
  isAtPlanLimit,
  normalizePlanStatus,
  normalizePlanTier,
  resolveEffectivePlan,
} from './plans';

import { DEFAULT_SHELL_THEME, type ShellTheme } from './shell-themes';
export { DEFAULT_SHELL_THEME, type ShellTheme };

export type ViewMode = 'list' | 'expanded' | 'column' | 'card' | 'magazine';
export type ListDensity = 'comfort' | 'compact' | 'ultra';
export type ThemeMode = 'light' | 'dark' | 'system';
export type FontFamily = 'sans' | 'serif';
export type SortOrder = 'newest' | 'oldest';
export type FilterMode = 'unread' | 'all';
export type SidebarSortMode = 'alpha' | 'unread';

export interface UserPreferences {
  defaultView: ViewMode;
  listDensity: ListDensity;
  theme: ThemeMode;
  fontSize: number; // px, default 16 (range 13-22)
  fontFamily: FontFamily;
  markReadOnOpen: boolean;
  markReadOnScroll: boolean;
  sortOrder: SortOrder;
  filterMode: FilterMode;
  sidebarFilterMode: FilterMode;
  sidebarSortMode: SidebarSortMode;
  sidebarCollapsed: boolean;
  columnListWidth: number;
  shellTheme: ShellTheme;
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  defaultView: 'list',
  listDensity: 'comfort',
  theme: 'light',
  fontSize: 16,
  fontFamily: 'sans',
  markReadOnOpen: true,
  markReadOnScroll: false,
  sortOrder: 'newest',
  filterMode: 'unread',
  sidebarFilterMode: 'all',
  sidebarSortMode: 'alpha',
  sidebarCollapsed: false,
  columnListWidth: 400,
  shellTheme: { ...DEFAULT_SHELL_THEME },
};

export interface User {
  id: string;
  email: string;
  username: string;
  handle: string | null;
  bio: string | null;
  profilePublic: boolean;
  profileShowBlogroll: boolean;
  profileShowStarred: boolean;
  profileShowStats: boolean;
  isAdmin: boolean;
  plan: PlanTier;
  planStatus: PlanStatus;
  planExpiresAt: number | null;
  preferences: UserPreferences;
  createdAt: number;
}

export interface PublicProfileFeed {
  feedId: string;
  title: string;
  url: string;
  siteUrl: string | null;
  description: string | null;
  iconUrl: string | null;
  folderName: string | null;
}

export interface PublicProfileStarredArticle {
  id: string;
  title: string;
  url: string;
  summary: string;
  feedTitle: string;
  feedIconUrl: string | null;
  publishedAt: number;
}

export interface PublicUserProfile {
  handle: string;
  username: string;
  bio: string | null;
  isOwner: boolean;
  isPrivatePreview: boolean;
  stats: {
    memberSince: number;
    feedCount: number;
  } | null;
  blogroll: PublicProfileFeed[] | null;
  starred: PublicProfileStarredArticle[] | null;
}

export interface Folder {
  id: string;
  name: string;
  icon: string | null;
  sortOrder: number;
  collapsed: boolean;
  viewMode: ViewMode | null;
  unreadCount: number;
}

/**
 * Sanitizes an optional folder emoji/icon string (trims, strips ASCII control chars,
 * caps length to safely allow compound/ZWJ/flag emojis, returns null when blank).
 */
export function sanitizeFolderIcon(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[\u0000-\u001F\u007F]/g, '').trim();
  if (!cleaned) return null;
  return Array.from(cleaned).slice(0, 8).join('');
}

export type FeedKind = 'rss' | 'newsletter';

export const MAX_NEWSLETTER_EMAILS_PER_FEED_DAY = 15;
export const MAX_NEWSLETTER_EMAILS_PER_USER_DAY = 200;

export interface NewsletterInbox {
  id: string;
  feedId: string;
  subscriptionId: string;
  label: string;
  address: string;
  localPart: string;
  folderId: string | null;
  paused: boolean;
  emailsReceived: number;
  emailsToday: number;
  dailyLimit: number;
  lastEmailAt: number | null;
  lastSenderEmail: string | null;
  unreadCount: number;
  createdAt: number;
}

export interface Subscription {
  id: string;
  feedId: string;
  folderId: string | null;
  title: string;
  customTitle: string | null;
  kind?: FeedKind;
  newsletterAddress?: string | null;
  newsletterPaused?: boolean;
  url: string;
  siteUrl: string | null;
  description: string | null;
  iconUrl: string | null;
  viewMode: ViewMode | null;
  sortOrder: number;
  alwaysExtract: boolean;
  lastFetchedAt: number | null;
  lastError: string | null;
  unreadCount: number;
}

export interface Tag {
  id: string;
  name: string;
  color: string;
  viewMode: ViewMode | null;
  articleCount: number;
}

export interface SavedSearch {
  id: string;
  name: string;
  query: string;
  viewMode: ViewMode | null;
  unreadCount: number;
  createdAt: number;
}

export interface Article {
  id: string;
  feedId: string;
  feedTitle: string;
  feedIconUrl: string | null;
  feedSiteUrl: string | null;
  folderId: string | null;
  url: string;
  title: string;
  author: string | null;
  summary: string;
  contentHtml: string;
  fullContentHtml: string | null;
  hasContent?: boolean;
  hasFullContent?: boolean;
  bodyLoaded?: boolean;
  thumbnailUrl: string | null;
  publishedAt: number;
  isRead: boolean;
  isStarred: boolean;
  isReadLater: boolean;
  isMuted: boolean;
  tags: Array<{ id: string; name: string; color: string }>;
}

export const MARK_UNREAD_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

/**
 * Once an article is read, it can only be marked unread again if it is younger than 30 days.
 */
export function canMarkArticleUnread(
  article: Pick<Article, 'isRead' | 'publishedAt'>,
  now = Date.now()
): boolean {
  if (!article.isRead) return true;
  return now - article.publishedAt < MARK_UNREAD_MAX_AGE_MS;
}

export type StreamTarget =
  | { type: 'dashboard' }
  | { type: 'all' }
  | { type: 'starred' }
  | { type: 'read_later' }
  | { type: 'folder'; id: string }
  | { type: 'feed'; id: string }
  | { type: 'tag'; id: string }
  | { type: 'saved_search'; id: string };

export type RuleField = 'title' | 'content' | 'author' | 'url';
export type RuleOperator = 'contains' | 'not_contains' | 'equals' | 'regex';

export interface RuleCondition {
  field: RuleField;
  operator: RuleOperator;
  value: string;
}

export interface RuleActions {
  markRead?: boolean;
  star?: boolean;
  mute?: boolean;
  addTagId?: string | null;
}

export interface Rule {
  id: string;
  name: string;
  enabled: boolean;
  scopeType: 'all' | 'folder' | 'feed';
  scopeId: string | null;
  matchMode: 'all' | 'any';
  conditions: RuleCondition[];
  actions: RuleActions;
  matchesCount: number;
  createdAt: number;
}

export interface SidebarSnapshot {
  folders: Folder[];
  subscriptions: Subscription[];
  tags: Tag[];
  savedSearches: SavedSearch[];
  counts: {
    allUnread: number;
    starred: number;
    readLater: number;
    today: number;
  };
}

export interface StarterFeed {
  title: string;
  url: string;
  folder: string;
  description: string;
}

export const STARTER_FEEDS: StarterFeed[] = [
  {
    title: 'Hacker News (Front Page)',
    url: 'https://hnrss.org/frontpage',
    folder: 'Tech & Engineering',
    description: 'Top stories from Hacker News',
  },
  {
    title: 'Cloudflare Blog',
    url: 'https://blog.cloudflare.com/rss/',
    folder: 'Tech & Engineering',
    description: 'Networking, Workers, security, and internet infrastructure',
  },
  {
    title: 'Lobsters',
    url: 'https://lobste.rs/rss',
    folder: 'Tech & Engineering',
    description: 'Computing-focused community link aggregator',
  },
  {
    title: 'Ars Technica',
    url: 'https://feeds.arstechnica.com/arstechnica/index',
    folder: 'News & Analysis',
    description: 'In-depth technology, science, and policy reporting',
  },
  {
    title: 'The Verge',
    url: 'https://www.theverge.com/rss/index.xml',
    folder: 'News & Analysis',
    description: 'Technology, culture, and product journalism',
  },
  {
    title: 'Smashing Magazine',
    url: 'https://www.smashingmagazine.com/feed/',
    folder: 'Design & Web',
    description: 'Web design, CSS, UX, and frontend engineering',
  },
];
