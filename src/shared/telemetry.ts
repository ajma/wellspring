export type TelemetryEventType =
  | 'article_open'
  | 'article_read_time'
  | 'outbound_click'
  | 'article_star'
  | 'article_read_later'
  | 'article_extract'
  | 'feed_subscribe';

export type TelemetrySurface =
  | 'list'
  | 'expanded'
  | 'column'
  | 'card'
  | 'magazine'
  | 'modal'
  | 'dashboard'
  | 'popular'
  | 'suggestions';

export type PopularWindow = '24h' | '7d' | '30d';

export interface TelemetryEventInput {
  eventType: TelemetryEventType;
  articleId?: string | null;
  feedId?: string | null;
  durationMs?: number;
  scrollDepth?: number | null;
  surface?: TelemetrySurface | null;
}

export interface PopularArticleMetrics {
  uniqueReaders: number;
  opens: number;
  outboundClicks: number;
  stars: number;
  readLaters: number;
  avgReadSec: number;
  totalReadSec: number;
  score: number;
}

export interface PopularArticle {
  articleId: string;
  feedId: string;
  feedTitle: string;
  feedUrl: string;
  feedIconUrl: string | null;
  siteUrl: string | null;
  title: string;
  url: string;
  author: string | null;
  summary: string;
  thumbnailUrl: string | null;
  publishedAt: number;
  isSubscribed: boolean;
  metrics: PopularArticleMetrics;
}

export interface FeedSuggestion {
  feedId: string | null;
  title: string;
  feedUrl: string;
  siteUrl: string | null;
  description: string | null;
  iconUrl: string | null;
  subscriberCount: number;
  overlapReaders: number;
  recentReaders: number;
  avgReadSec: number;
  opens30d: number;
  outboundClicks30d: number;
  stars30d: number;
  score: number;
  reason: string;
}

export interface AdminTelemetryOverview {
  generatedAt: number;
  totals: {
    eventsTotal: number;
    events24h: number;
    events7d: number;
    activeReaders7d: number;
    totalReadSec7d: number;
    avgReadSecPerArticle7d: number;
    outboundClicks7d: number;
    opens7d: number;
  };
  topArticles7d: Array<{
    articleId: string;
    title: string;
    feedTitle: string;
    url: string;
    uniqueReaders: number;
    opens: number;
    outboundClicks: number;
    avgReadSec: number;
    totalReadSec: number;
    score: number;
  }>;
  topFeeds30d: Array<{
    feedId: string;
    title: string;
    feedUrl: string;
    subscriberCount: number;
    uniqueReaders: number;
    opens: number;
    outboundClicks: number;
    avgReadSec: number;
    totalReadSec: number;
  }>;
}

/**
 * Privacy thresholds for community analytics.
 *
 * Aggregate engagement is only ever surfaced once enough distinct readers are
 * behind it that no individual's reading can be inferred from it. On a small
 * instance these floors intentionally leave Popular Articles sparse and push
 * Suggested Sites onto the curated directory — an empty shelf is the correct
 * output when there is not yet enough traffic to anonymize.
 */

/** Minimum distinct readers before an article may appear in Popular Articles. */
export const MIN_POPULAR_UNIQUE_READERS = 5;

/** Minimum distinct subscribers before a feed may be surfaced as a community suggestion. */
export const MIN_SUGGESTION_SUBSCRIBERS = 5;

/** Minimum overlapping co-subscribers before the collaborative signal may be used or named. */
export const MIN_SUGGESTION_OVERLAP_READERS = 5;

/** Raw per-event telemetry retention. Beyond this only anonymous rollups remain. */
export const TELEMETRY_RAW_RETENTION_DAYS = 7;
