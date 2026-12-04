import { useCallback, useEffect, useRef } from 'react';
import type { TelemetryEventInput, TelemetrySurface } from '../../shared/telemetry';

export interface ActiveReadingTarget {
  articleId: string;
  feedId: string;
  surface: TelemetrySurface;
}

const IDLE_PAUSE_MS = 60_000; // pause timer after 60s of inactivity
const FLUSH_INTERVAL_MS = 5_000;
const DWELL_HEARTBEAT_MS = 30_000;
const MIN_DWELL_MS = 1_000;

function flushWithTransport(events: TelemetryEventInput[], preferBeacon: boolean): void {
  if (events.length === 0) return;
  const body = JSON.stringify({ events });
  if (preferBeacon && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
    const blob = new Blob([body], { type: 'text/plain;charset=UTF-8' });
    if (navigator.sendBeacon('/api/telemetry/events', blob)) {
      return;
    }
  }
  void fetch('/api/telemetry/events', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body,
    keepalive: true,
  }).catch(() => {});
}

/**
 * Tracks article opens, active reading dwell time (paused when tab is hidden
 * or user is idle), outbound clicks, stars, read-later saves, article extractions, and subscribes.
 * Batches events and flushes reliably via sendBeacon / keepalive.
 */
export function useReadingTelemetry(
  enabled: boolean,
  activeTarget: ActiveReadingTarget | null
) {
  const queueRef = useRef<TelemetryEventInput[]>([]);
  const activeRef = useRef<ActiveReadingTarget | null>(null);
  const lastOpenedKeyRef = useRef<string | null>(null);

  // Dwell-time tracking state
  const accumulatedMsRef = useRef<number>(0);
  const lastTickAtRef = useRef<number>(Date.now());
  const lastActivityAtRef = useRef<number>(Date.now());
  const isVisibleRef = useRef<boolean>(
    typeof document !== 'undefined' ? document.visibilityState === 'visible' : true
  );

  const enqueue = useCallback(
    (event: TelemetryEventInput) => {
      if (!enabled) return;
      queueRef.current.push(event);
      if (queueRef.current.length >= 20) {
        const batch = queueRef.current.splice(0, 50);
        flushWithTransport(batch, false);
      }
    },
    [enabled]
  );

  const flushQueue = useCallback((preferBeacon = false) => {
    if (queueRef.current.length === 0) return;
    const batch = queueRef.current.splice(0, 50);
    flushWithTransport(batch, preferBeacon);
  }, []);

  const accumulateElapsed = useCallback(() => {
    const now = Date.now();
    const delta = now - lastTickAtRef.current;
    lastTickAtRef.current = now;
    if (!activeRef.current || !isVisibleRef.current) return;
    if (now - lastActivityAtRef.current > IDLE_PAUSE_MS) return;
    if (delta > 0 && delta < IDLE_PAUSE_MS) {
      accumulatedMsRef.current += delta;
    }
  }, []);

  const commitCurrentReadTime = useCallback(
    (preferBeacon = false) => {
      accumulateElapsed();
      const target = activeRef.current;
      const ms = Math.round(accumulatedMsRef.current);
      accumulatedMsRef.current = 0;
      if (enabled && target && ms >= MIN_DWELL_MS) {
        queueRef.current.push({
          eventType: 'article_read_time',
          articleId: target.articleId,
          feedId: target.feedId,
          durationMs: ms,
          surface: target.surface,
        });
      }
      if (preferBeacon) {
        flushQueue(true);
      }
    },
    [accumulateElapsed, enabled, flushQueue]
  );

  const targetArticleId = activeTarget?.articleId;
  const targetFeedId = activeTarget?.feedId;
  const targetSurface = activeTarget?.surface;

  // Track changes to active article
  useEffect(() => {
    if (!enabled) {
      activeRef.current = null;
      accumulatedMsRef.current = 0;
      lastOpenedKeyRef.current = null;
      return;
    }

    const nextTarget: ActiveReadingTarget | null =
      targetArticleId && targetFeedId && targetSurface
        ? { articleId: targetArticleId, feedId: targetFeedId, surface: targetSurface }
        : null;

    const prev = activeRef.current;
    const sameArticle =
      prev &&
      nextTarget &&
      prev.articleId === nextTarget.articleId &&
      prev.surface === nextTarget.surface;

    if (sameArticle) return;

    // Flush dwell time for previous article before switching
    if (prev) {
      commitCurrentReadTime(false);
    }

    activeRef.current = nextTarget;
    accumulatedMsRef.current = 0;
    lastTickAtRef.current = Date.now();
    lastActivityAtRef.current = Date.now();

    if (nextTarget) {
      const openKey = `${nextTarget.articleId}:${nextTarget.surface}`;
      if (lastOpenedKeyRef.current !== openKey) {
        lastOpenedKeyRef.current = openKey;
        enqueue({
          eventType: 'article_open',
          articleId: nextTarget.articleId,
          feedId: nextTarget.feedId,
          surface: nextTarget.surface,
        });
      }
    } else {
      lastOpenedKeyRef.current = null;
    }
  }, [
    enabled,
    targetArticleId,
    targetFeedId,
    targetSurface,
    commitCurrentReadTime,
    enqueue,
  ]);

  // Activity listeners, visibility pause/resume, heartbeat, and pagehide flush
  useEffect(() => {
    if (!enabled) return;

    const markActive = () => {
      const now = Date.now();
      // If returning from idle, reset lastTick so idle time isn't counted
      if (now - lastActivityAtRef.current > IDLE_PAUSE_MS) {
        lastTickAtRef.current = now;
      }
      lastActivityAtRef.current = now;
    };

    const onVisibilityChange = () => {
      const visible = document.visibilityState === 'visible';
      if (!visible) {
        commitCurrentReadTime(true);
        isVisibleRef.current = false;
      } else {
        isVisibleRef.current = true;
        lastTickAtRef.current = Date.now();
        lastActivityAtRef.current = Date.now();
      }
    };

    const onBlur = () => {
      accumulateElapsed();
      isVisibleRef.current = false;
    };

    const onFocus = () => {
      isVisibleRef.current = document.visibilityState === 'visible';
      lastTickAtRef.current = Date.now();
      lastActivityAtRef.current = Date.now();
    };

    const onPageHide = () => {
      commitCurrentReadTime(true);
    };

    const activityEvents: Array<keyof WindowEventMap> = [
      'pointerdown',
      'mousemove',
      'keydown',
      'scroll',
      'touchstart',
    ];
    for (const ev of activityEvents) {
      window.addEventListener(ev, markActive, { passive: true, capture: true });
    }
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    window.addEventListener('pagehide', onPageHide);

    const tickInterval = window.setInterval(() => {
      accumulateElapsed();
      if (accumulatedMsRef.current >= DWELL_HEARTBEAT_MS) {
        commitCurrentReadTime(false);
      }
    }, 2_000);

    const flushInterval = window.setInterval(() => {
      flushQueue(false);
    }, FLUSH_INTERVAL_MS);

    return () => {
      window.clearInterval(tickInterval);
      window.clearInterval(flushInterval);
      for (const ev of activityEvents) {
        window.removeEventListener(ev, markActive, { capture: true });
      }
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('pagehide', onPageHide);
      commitCurrentReadTime(true);
    };
  }, [enabled, accumulateElapsed, commitCurrentReadTime, flushQueue]);

  const trackOutboundClick = useCallback(
    (articleId: string, feedId: string, surface: TelemetrySurface = 'modal') => {
      enqueue({ eventType: 'outbound_click', articleId, feedId, surface });
      flushQueue(false);
    },
    [enqueue, flushQueue]
  );

  const trackArticleOpen = useCallback(
    (articleId: string, feedId: string, surface: TelemetrySurface) => {
      enqueue({ eventType: 'article_open', articleId, feedId, surface });
    },
    [enqueue]
  );

  const trackStar = useCallback(
    (articleId: string, feedId: string) => {
      enqueue({ eventType: 'article_star', articleId, feedId });
    },
    [enqueue]
  );

  const trackReadLater = useCallback(
    (articleId: string, feedId: string) => {
      enqueue({ eventType: 'article_read_later', articleId, feedId });
    },
    [enqueue]
  );

  const trackExtract = useCallback(
    (articleId: string, feedId: string) => {
      enqueue({ eventType: 'article_extract', articleId, feedId });
    },
    [enqueue]
  );

  const trackSubscribe = useCallback(
    (feedId: string, surface: TelemetrySurface = 'suggestions') => {
      enqueue({ eventType: 'feed_subscribe', feedId, surface });
      flushQueue(false);
    },
    [enqueue, flushQueue]
  );

  return {
    trackOutboundClick,
    trackArticleOpen,
    trackStar,
    trackReadLater,
    trackExtract,
    trackSubscribe,
  };
}
