import { useEffect, useRef } from 'react';
import type { Article } from '../../shared/types';

interface UseMarkReadOnScrollOptions {
  enabled: boolean;
  containerRef: React.RefObject<HTMLDivElement | null>;
  articles: Article[];
  onMarkBatchRead: (articleIds: string[]) => void;
}

/**
 * Watches vertical scroll in the main article stream and marks unread articles
 * as read once their bottom edge scrolls past the top of the viewport,
 * batching server writes to keep scrolling 60fps and D1 writes minimal.
 */
export function useMarkReadOnScroll({
  enabled,
  containerRef,
  articles,
  onMarkBatchRead,
}: UseMarkReadOnScrollOptions): void {
  const articlesRef = useRef<Article[]>(articles);
  articlesRef.current = articles;
  const onMarkBatchReadRef = useRef(onMarkBatchRead);
  onMarkBatchReadRef.current = onMarkBatchRead;

  const queuedIdsRef = useRef<Set<string>>(new Set());
  const alreadyQueuedRef = useRef<Set<string>>(new Set());

  // Reset tracked set when the article list resets to a new stream
  const firstId = articles[0]?.id ?? '';
  useEffect(() => {
    void firstId;
    void enabled;
    alreadyQueuedRef.current.clear();
  }, [firstId, enabled]);

  useEffect(() => {
    const container = containerRef.current;
    if (!enabled || !container) return;

    let rafId: number | null = null;
    let flushTimer: number | null = null;

    const flush = () => {
      if (flushTimer !== null) {
        window.clearTimeout(flushTimer);
        flushTimer = null;
      }
      if (queuedIdsRef.current.size === 0) return;
      const ids = Array.from(queuedIdsRef.current);
      queuedIdsRef.current.clear();
      onMarkBatchReadRef.current(ids);
    };

    const scanPassedArticles = () => {
      rafId = null;
      if (!container || container.scrollTop < 24) return;

      const unreadIds = new Set<string>();
      for (const a of articlesRef.current) {
        if (!a.isRead && !alreadyQueuedRef.current.has(a.id)) {
          unreadIds.add(a.id);
        }
      }
      if (unreadIds.size === 0) return;

      const topLine = container.getBoundingClientRect().top + 12;
      const elements = container.querySelectorAll<HTMLElement>('[data-article-id]');
      let foundNew = false;

      for (const el of elements) {
        const id = el.dataset.articleId;
        if (!id || !unreadIds.has(id)) continue;
        const rect = el.getBoundingClientRect();
        // Only mark once the entire item has scrolled above the top edge
        if (rect.height > 0 && rect.bottom <= topLine) {
          alreadyQueuedRef.current.add(id);
          queuedIdsRef.current.add(id);
          foundNew = true;
        } else if (rect.top > topLine + 120) {
          // Elements are rendered in top-to-bottom order; stop early
          break;
        }
      }

      if (foundNew) {
        if (flushTimer !== null) window.clearTimeout(flushTimer);
        flushTimer = window.setTimeout(flush, 320);
      }
    };

    const onScroll = () => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(scanPassedArticles);
      }
    };

    container.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      container.removeEventListener('scroll', onScroll);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      flush();
    };
  }, [enabled, containerRef]);
}
