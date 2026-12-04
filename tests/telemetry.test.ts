import { describe, expect, it } from 'vitest';
import {
  MAX_READ_TIME_CHUNK_MS,
  computeArticlePopularityScore,
  computeFeedSuggestionScore,
  normalizePopularWindow,
  sanitizeTelemetryEvent,
} from '../src/worker/telemetry';

describe('Telemetry sanitization & scoring', () => {
  it('sanitizes valid events and drops invalid or sub-threshold read times', () => {
    expect(sanitizeTelemetryEvent(null)).toBeNull();
    expect(sanitizeTelemetryEvent({ eventType: 'unknown', articleId: 'a1' })).toBeNull();
    expect(sanitizeTelemetryEvent({ eventType: 'article_open' })).toBeNull();
    expect(sanitizeTelemetryEvent({ eventType: 'feed_subscribe' })).toBeNull();

    // Too short read_time (<500ms) is dropped
    expect(
      sanitizeTelemetryEvent({
        eventType: 'article_read_time',
        articleId: 'a1',
        feedId: 'f1',
        durationMs: 250,
      })
    ).toBeNull();

    // Excessively long read_time chunk is clamped
    const clamped = sanitizeTelemetryEvent({
      eventType: 'article_read_time',
      articleId: 'a1',
      feedId: 'f1',
      durationMs: 99_999_999,
      scrollDepth: 150,
      surface: 'modal',
    });
    expect(clamped).toEqual({
      eventType: 'article_read_time',
      articleId: 'a1',
      feedId: 'f1',
      durationMs: MAX_READ_TIME_CHUNK_MS,
      scrollDepth: 100,
      surface: 'modal',
    });

    // Valid feed_subscribe event
    expect(
      sanitizeTelemetryEvent({
        eventType: 'feed_subscribe',
        feedId: 'f1',
        surface: 'suggestions',
      })
    ).toEqual({
      eventType: 'feed_subscribe',
      articleId: null,
      feedId: 'f1',
      durationMs: 0,
      scrollDepth: null,
      surface: 'suggestions',
    });
  });

  it('normalizes popularity time windows safely', () => {
    expect(normalizePopularWindow('24h')).toBe('24h');
    expect(normalizePopularWindow('7d')).toBe('7d');
    expect(normalizePopularWindow('30d')).toBe('30d');
    expect(normalizePopularWindow('999d')).toBe('7d');
    expect(normalizePopularWindow(undefined)).toBe('7d');
  });

  it('ranks articles with higher reader reach, reading time, and recency higher', () => {
    const now = 1_760_000_000_000;
    const recentEngaged = computeArticlePopularityScore({
      uniqueReaders: 10,
      opens: 12,
      outboundClicks: 4,
      stars: 2,
      readLaters: 1,
      extractions: 3,
      totalReadMs: 10 * 90_000, // 90s avg read
      publishedAt: now - 3 * 3_600_000,
      now,
    });

    const recentSkimmed = computeArticlePopularityScore({
      uniqueReaders: 10,
      opens: 10,
      outboundClicks: 0,
      stars: 0,
      readLaters: 0,
      extractions: 0,
      totalReadMs: 10 * 3_000, // 3s skim
      publishedAt: now - 3 * 3_600_000,
      now,
    });

    const olderEngaged = computeArticlePopularityScore({
      uniqueReaders: 10,
      opens: 12,
      outboundClicks: 4,
      stars: 2,
      readLaters: 1,
      extractions: 3,
      totalReadMs: 10 * 90_000,
      publishedAt: now - 10 * 86_400_000, // 10 days old
      now,
    });

    expect(recentEngaged).toBeGreaterThan(recentSkimmed);
    expect(recentEngaged).toBeGreaterThan(olderEngaged);
  });

  it('caps per-reader dwell time so one idle tab cannot inflate popularity', () => {
    const now = 1_760_000_000_000;
    const oneHourIdle = computeArticlePopularityScore({
      uniqueReaders: 1,
      opens: 1,
      outboundClicks: 0,
      stars: 0,
      readLaters: 0,
      extractions: 0,
      totalReadMs: 3_600_000, // 1h
      publishedAt: now - 3_600_000,
      now,
    });
    const tenHoursIdle = computeArticlePopularityScore({
      uniqueReaders: 1,
      opens: 1,
      outboundClicks: 0,
      stars: 0,
      readLaters: 0,
      extractions: 0,
      totalReadMs: 36_000_000, // 10h
      publishedAt: now - 3_600_000,
      now,
    });
    expect(oneHourIdle).toBe(tenHoursIdle);
  });

  it('scores feed suggestions using collaborative overlap and engagement with clear reasons', () => {
    const overlapFeed = computeFeedSuggestionScore({
      subscriberCount: 6,
      overlapReaders: 3,
      recentReaders: 5,
      opens30d: 30,
      outboundClicks30d: 10,
      stars30d: 5,
      totalReadMs30d: 30 * 120_000,
    });
    const coldFeed = computeFeedSuggestionScore({
      subscriberCount: 1,
      overlapReaders: 0,
      recentReaders: 0,
      opens30d: 0,
      outboundClicks30d: 0,
      stars30d: 0,
      totalReadMs30d: 0,
    });

    expect(overlapFeed.score).toBeGreaterThan(coldFeed.score);
    expect(overlapFeed.avgReadSec).toBe(120);
    // Overlap of 3 is below MIN_SUGGESTION_OVERLAP_READERS, so the reason must not
    // name the cohort; recentReaders meets MIN_POPULAR_UNIQUE_READERS so engagement reason applies.
    expect(overlapFeed.reason).not.toContain('similar feeds');
    expect(overlapFeed.reason).toBe('High engagement · avg 2m 0s read');
    // A feed with a single subscriber must not be described by that count at all
    expect(coldFeed.reason).toBe('Recommended feed');
    expect(coldFeed.reason).not.toMatch(/\d/);

    // At the floor, the cohort is large enough to name
    const atFloor = computeFeedSuggestionScore({
      subscriberCount: 12,
      overlapReaders: 6,
      recentReaders: 6,
      opens30d: 30,
      outboundClicks30d: 10,
      stars30d: 5,
      totalReadMs30d: 30 * 120_000,
    });
    expect(atFloor.reason).toBe('Followed by 6 readers with similar feeds');
  });
});
