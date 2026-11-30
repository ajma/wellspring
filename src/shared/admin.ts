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
    mobilized: number;
    textBytes: number;
    mobilizationsToday: number;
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
  createdAt: number;
  feedsCount: number;
  foldersCount: number;
  tagsCount: number;
  rulesCount: number;
  starredCount: number;
  activeSessions: number;
  mobilizationsToday: number;
}
