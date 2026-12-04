import {
  MIN_POPULAR_UNIQUE_READERS,
  MIN_SUGGESTION_OVERLAP_READERS,
  MIN_SUGGESTION_SUBSCRIBERS,
  type PopularWindow,
  type TelemetryEventInput,
  type TelemetryEventType,
  type TelemetrySurface,
} from '../shared/telemetry';

export const VALID_TELEMETRY_EVENTS = new Set<TelemetryEventType>([
  'article_open',
  'article_read_time',
  'outbound_click',
  'article_star',
  'article_read_later',
  'article_extract',
  'feed_subscribe',
]);

export const VALID_TELEMETRY_SURFACES = new Set<TelemetrySurface>([
  'list',
  'expanded',
  'column',
  'card',
  'magazine',
  'modal',
  'dashboard',
  'popular',
  'suggestions',
]);

// Bounds for reading-time heartbeats so idle tabs can never skew metrics
export const MIN_READ_TIME_MS = 500;
export const MAX_READ_TIME_CHUNK_MS = 10 * 60 * 1000; // 10 minutes per flush chunk
export const MAX_EFFECTIVE_READ_SEC_PER_READER = 15 * 60; // 15 min cap per reader in popularity scoring

export interface SanitizedTelemetryEvent {
  eventType: TelemetryEventType;
  articleId: string | null;
  feedId: string | null;
  durationMs: number;
  scrollDepth: number | null;
  surface: TelemetrySurface | null;
}

export function sanitizeTelemetryEvent(raw: unknown): SanitizedTelemetryEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const input = raw as Partial<TelemetryEventInput>;
  if (!input.eventType || !VALID_TELEMETRY_EVENTS.has(input.eventType)) {
    return null;
  }

  const articleId =
    typeof input.articleId === 'string' && input.articleId.trim().length > 0
      ? input.articleId.trim().slice(0, 128)
      : null;
  const feedId =
    typeof input.feedId === 'string' && input.feedId.trim().length > 0
      ? input.feedId.trim().slice(0, 128)
      : null;

  // Require an articleId for article events and feedId for feed_subscribe
  if (input.eventType === 'feed_subscribe') {
    if (!feedId) return null;
  } else if (!articleId) {
    return null;
  }

  let durationMs = 0;
  if (input.eventType === 'article_read_time') {
    const parsed = Math.round(Number(input.durationMs) || 0);
    if (parsed < MIN_READ_TIME_MS) return null;
    durationMs = Math.min(MAX_READ_TIME_CHUNK_MS, parsed);
  }

  let scrollDepth: number | null = null;
  if (input.scrollDepth !== undefined && input.scrollDepth !== null) {
    const depth = Math.round(Number(input.scrollDepth));
    if (Number.isFinite(depth)) {
      scrollDepth = Math.max(0, Math.min(100, depth));
    }
  }

  const surface =
    input.surface && VALID_TELEMETRY_SURFACES.has(input.surface) ? input.surface : null;

  return {
    eventType: input.eventType,
    articleId,
    feedId,
    durationMs,
    scrollDepth,
    surface,
  };
}

export function normalizePopularWindow(raw: string | undefined | null): PopularWindow {
  if (raw === '24h' || raw === '30d') return raw;
  return '7d';
}

export function getWindowDays(window: PopularWindow): number {
  if (window === '24h') return 2; // include yesterday + today UTC buckets and filter by exact cutoff
  if (window === '30d') return 30;
  return 7;
}

export function getWindowCutoffMs(window: PopularWindow, now = Date.now()): number {
  const hours = window === '24h' ? 24 : window === '30d' ? 30 * 24 : 7 * 24;
  return now - hours * 3_600_000;
}

export function getUtcDayString(ts = Date.now()): string {
  return new Date(ts).toISOString().slice(0, 10);
}

export interface ArticlePopularityInput {
  uniqueReaders: number;
  opens: number;
  outboundClicks: number;
  stars: number;
  readLaters: number;
  extractions: number;
  totalReadMs: number;
  publishedAt: number;
  now?: number;
}

/**
 * Computes a time-decayed engagement popularity score for an article.
 * Rewards distinct readers, meaningful reading dwell time (capped per reader),
 * outbound clicks, stars, and read-later saves, while gently decaying older items.
 */
export function computeArticlePopularityScore(input: ArticlePopularityInput): number {
  const now = input.now ?? Date.now();
  const readers = Math.max(0, input.uniqueReaders);
  const opens = Math.max(0, input.opens);
  const clicks = Math.max(0, input.outboundClicks);
  const stars = Math.max(0, input.stars);
  const readLaters = Math.max(0, input.readLaters);
  const extractions = Math.max(0, input.extractions);

  const rawReadSec = Math.max(0, input.totalReadMs) / 1000;
  const maxAllowedReadSec = Math.max(1, readers) * MAX_EFFECTIVE_READ_SEC_PER_READER;
  const cappedReadSec = Math.min(rawReadSec, maxAllowedReadSec);
  const avgReadSec = readers > 0 ? cappedReadSec / readers : rawReadSec;

  // Engaged dwell bonus: 1 point per 20s average read time (log-damped) scaled by reader reach
  const dwellSignal = Math.log1p(avgReadSec / 15) * (1 + Math.min(readers, 25) * 0.5);

  const rawEngagement =
    readers * 4.0 +
    Math.min(opens, Math.max(readers * 3, 5)) * 0.5 +
    clicks * 2.5 +
    stars * 3.5 +
    readLaters * 2.0 +
    extractions * 1.2 +
    dwellSignal * 2.5;

  if (rawEngagement <= 0) return 0;

  const ageHours = Math.max(0, (now - input.publishedAt) / 3_600_000);
  // Gentle time decay (half-life ~36h) so fresh stories rise while great longreads stay visible for days
  const decay = Math.pow(ageHours / 24 + 1.5, 0.85);
  return Math.round((rawEngagement / decay) * 100) / 100;
}

export interface FeedSuggestionInput {
  subscriberCount: number;
  overlapReaders: number;
  recentReaders: number;
  opens30d: number;
  outboundClicks30d: number;
  stars30d: number;
  totalReadMs30d: number;
}

export function computeFeedSuggestionScore(input: FeedSuggestionInput): {
  score: number;
  avgReadSec: number;
  reason: string;
} {
  const subscribers = Math.max(0, input.subscriberCount);
  const overlap = Math.max(0, input.overlapReaders);
  const recentReaders = Math.max(0, input.recentReaders);
  const opens = Math.max(0, input.opens30d);
  const clicks = Math.max(0, input.outboundClicks30d);
  const stars = Math.max(0, input.stars30d);
  const readSec = Math.max(0, input.totalReadMs30d) / 1000;
  const avgReadSec = opens > 0 ? Math.round(readSec / Math.max(1, opens)) : 0;

  const engagementScore =
    overlap * 8.0 +
    recentReaders * 3.0 +
    subscribers * 2.0 +
    Math.log1p(opens) * 1.8 +
    Math.log1p(clicks) * 2.2 +
    stars * 2.5 +
    Math.log1p(Math.min(readSec, 36000) / 30) * 2.0;

  // Reasons must never name a reader count or engagement metric small enough to
  // point at individuals, so each branch is gated on the same floors the routes enforce.
  let reason = 'Recommended feed';
  if (overlap >= MIN_SUGGESTION_OVERLAP_READERS) {
    reason = `Followed by ${overlap} readers with similar feeds`;
  } else if (recentReaders >= MIN_POPULAR_UNIQUE_READERS && avgReadSec >= 60 && opens >= 3) {
    const mins = Math.floor(avgReadSec / 60);
    const rem = avgReadSec % 60;
    reason = `High engagement · avg ${mins}m ${rem}s read`;
  } else if (recentReaders >= MIN_POPULAR_UNIQUE_READERS) {
    reason = 'Trending across Wellspring';
  } else if (subscribers >= MIN_SUGGESTION_SUBSCRIBERS) {
    reason = `Followed by ${subscribers} readers`;
  }

  return {
    score: Math.round(engagementScore * 100) / 100,
    avgReadSec,
    reason,
  };
}
