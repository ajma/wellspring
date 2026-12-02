import React, { useLayoutEffect, useRef } from 'react';
import type { ArticleViewCommonProps } from './ListView';
import { smoothScrollToElement } from '../../utils/scroll';
import { ArticleActionsBar } from '../ArticleActionsBar';
import { ArticleBody } from '../ArticleBody';

export const ExpandedView: React.FC<ArticleViewCommonProps> = ({
  articles,
  selectedIndex,
  fontSize,
  fontFamily,
  extractedIds,
  extractingId,
  autoExtractFeedIds,
  onToggleFeedAlwaysExtract,
  onSelectFeed,
  onSelectIndex,
  onToggleRead,
  onToggleStar,
  onToggleReadLater,
  onToggleExtract,
  onOpenTags,
  onOpenOriginal,
  onTrackOutboundClick,
  onMarkAboveRead,
  onMarkBelowRead,
  hasMore,
  loadingMore,
  onLoadMore,
}) => {
  const itemRefs = useRef<Map<string, HTMLElement>>(new Map());
  const selectedId = articles[selectedIndex]?.id ?? null;

  useLayoutEffect(() => {
    if (!selectedId) return;
    const el = itemRefs.current.get(selectedId);
    if (el) {
      smoothScrollToElement(el, { block: 'start', offsetTop: 12, durationMs: 210 });
    }
  }, [selectedId]);

  return (
    <div className="w-full px-4 sm:px-6 pt-4 pb-[40vh] space-y-4">
      {articles.map((article, idx) => {
        const isSelected = idx === selectedIndex;
        const showExtracted = extractedIds.has(article.id);
        const extracting = extractingId === article.id;

        return (
          <article
            key={article.id}
            data-article-id={article.id}
            ref={(el) => {
              if (el) itemRefs.current.set(article.id, el);
              else itemRefs.current.delete(article.id);
            }}
            onClick={() => onSelectIndex(idx, true)}
            className="scroll-mt-3 rounded-lg border overflow-hidden transition-[border-color,box-shadow] duration-150 ease-out"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              borderColor: isSelected ? 'var(--accent)' : 'var(--border)',
              borderLeftWidth: isSelected ? '4px' : '1px',
              boxShadow: isSelected ? '0 0 0 2px var(--accent-subtle)' : 'none',
            }}
          >
            <div className="px-5 sm:px-7 pt-5 pb-4">
              <ArticleBody
                article={article}
                fontSize={fontSize}
                fontFamily={fontFamily}
                showExtracted={showExtracted}
                extracting={extracting}
                alwaysExtractFeed={autoExtractFeedIds.has(article.feedId)}
                onToggleExtracted={() => onToggleExtract(article)}
                onToggleAlwaysExtractFeed={() => onToggleFeedAlwaysExtract(article.feedId)}
                onSelectFeed={onSelectFeed}
                onOutboundClick={() => onTrackOutboundClick?.(article)}
              />
            </div>

            <div
              className="px-4 sm:px-6 py-1.5 border-t"
              style={{
                backgroundColor: 'var(--bg-chrome)',
                borderColor: 'var(--border)',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <ArticleActionsBar
                article={article}
                showExtracted={showExtracted}
                extracting={extracting}
                onToggleRead={() => onToggleRead(article)}
                onToggleStar={() => onToggleStar(article)}
                onToggleReadLater={() => onToggleReadLater(article)}
                onToggleExtract={() => onToggleExtract(article)}
                onOpenTags={() => onOpenTags(article)}
                onOpenOriginal={() => onOpenOriginal(article)}
                onMarkAboveRead={() => onMarkAboveRead(idx)}
                onMarkBelowRead={() => onMarkBelowRead(idx)}
              />
            </div>
          </article>
        );
      })}

      {hasMore && (
        <div className="py-4 text-center">
          <button
            type="button"
            onClick={onLoadMore}
            disabled={loadingMore}
            className="px-4 py-2 text-xs font-medium rounded-md border hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-50"
            style={{ borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }}
          >
            {loadingMore ? 'Loading more…' : 'Load more articles'}
          </button>
        </div>
      )}
    </div>
  );
};
