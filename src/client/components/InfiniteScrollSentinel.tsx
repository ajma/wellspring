import React, { useEffect, useRef } from 'react';
import { Loader2 } from 'lucide-react';
import { findScrollParent } from '../utils/scroll';

interface InfiniteScrollSentinelProps {
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
  compact?: boolean;
}

/**
 * Triggers `onLoadMore` automatically via IntersectionObserver as the user
 * approaches the bottom of the nearest scroll container (400px ahead),
 * with a clickable fallback button if needed.
 */
export const InfiniteScrollSentinel: React.FC<InfiniteScrollSentinelProps> = ({
  hasMore,
  loadingMore,
  onLoadMore,
  compact = false,
}) => {
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const onLoadMoreRef = useRef(onLoadMore);
  onLoadMoreRef.current = onLoadMore;

  useEffect(() => {
    if (!hasMore || loadingMore) return;
    const el = sentinelRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;

    const scrollParent = findScrollParent(el);
    const root =
      scrollParent && scrollParent !== document.documentElement && scrollParent !== document.body
        ? scrollParent
        : null;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          onLoadMoreRef.current();
        }
      },
      {
        root,
        rootMargin: '0px 0px 400px 0px',
        threshold: 0,
      }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, loadingMore]);

  if (!hasMore) return null;

  return (
    <div
      ref={sentinelRef}
      className={`${compact ? 'p-4' : 'py-6'} flex items-center justify-center`}
    >
      {loadingMore ? (
        <div
          className="inline-flex items-center gap-2 text-xs"
          style={{ color: 'var(--text-muted)' }}
        >
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          <span>{compact ? 'Loading…' : 'Loading more articles…'}</span>
        </div>
      ) : (
        <button
          type="button"
          onClick={onLoadMore}
          className="px-3.5 py-1.5 text-xs font-medium rounded-md border hover:bg-[var(--bg-hover)] cursor-pointer transition-colors"
          style={{ borderColor: 'var(--border-strong)', color: 'var(--text-muted)' }}
        >
          {compact ? 'Load more' : 'Load more articles'}
        </button>
      )}
    </div>
  );
};
