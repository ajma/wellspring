import React, { useCallback, useEffect, useRef } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { Article, FontFamily } from '../../shared/types';
import { useHorizontalSwipe } from '../hooks/useHorizontalSwipe';
import { ArticleActionsBar } from './ArticleActionsBar';
import { ArticleBody } from './ArticleBody';

interface ArticleModalProps {
  article: Article;
  hasPrev: boolean;
  hasNext: boolean;
  fontSize: number;
  fontFamily: FontFamily;
  showExtracted: boolean;
  extracting: boolean;
  alwaysExtractFeed?: boolean;
  scrollContainerRef?: React.RefObject<HTMLDivElement | null>;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
  onToggleRead: () => void;
  onToggleStar: () => void;
  onToggleReadLater: () => void;
  onToggleExtract: () => void;
  onToggleAlwaysExtractFeed?: () => void;
  onSelectFeed?: (feedId: string) => void;
  onOpenTags: () => void;
  onOpenOriginal: () => void;
  onOutboundClick?: () => void;
  onMarkAboveRead: () => void;
  onMarkBelowRead: () => void;
}

export const ArticleModal: React.FC<ArticleModalProps> = ({
  article,
  hasPrev,
  hasNext,
  fontSize,
  fontFamily,
  showExtracted,
  extracting,
  alwaysExtractFeed = false,
  scrollContainerRef,
  onPrev,
  onNext,
  onClose,
  onToggleRead,
  onToggleStar,
  onToggleReadLater,
  onToggleExtract,
  onToggleAlwaysExtractFeed,
  onSelectFeed,
  onOpenTags,
  onOpenOriginal,
  onOutboundClick,
  onMarkAboveRead,
  onMarkBelowRead,
}) => {
  const localRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = scrollContainerRef ?? localRef;
  const swipeContentRef = useRef<HTMLDivElement | null>(null);
  const navDirectionRef = useRef<'next' | 'prev'>('next');
  const navViaSwipeRef = useRef<boolean>(false);

  useEffect(() => {
    void article.id;
    const el = bodyRef.current;
    if (el) {
      el.scrollTop = 0;
    }
  }, [article.id, bodyRef]);

  const handlePrev = useCallback(
    (viaSwipe = false) => {
      navDirectionRef.current = 'prev';
      navViaSwipeRef.current = viaSwipe;
      onPrev();
    },
    [onPrev]
  );

  const handleNext = useCallback(
    (viaSwipe = false) => {
      navDirectionRef.current = 'next';
      navViaSwipeRef.current = viaSwipe;
      onNext();
    },
    [onNext]
  );

  const swipeIndicator = useHorizontalSwipe({
    containerRef: bodyRef,
    contentRef: swipeContentRef,
    hasPrev,
    hasNext,
    onPrev: () => handlePrev(true),
    onNext: () => handleNext(true),
  });

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-0 sm:p-6 bg-black/50 modal-backdrop-enter"
      onClick={onClose}
    >
      <div
        data-ui-region="Article Modal"
        data-ui-group="overlay"
        className="w-full h-full sm:h-auto sm:max-w-[92vw] xl:max-w-[1400px] max-h-[100dvh] sm:max-h-[92vh] rounded-none sm:rounded-xl border-0 sm:border flex flex-col overflow-hidden modal-panel-enter"
        style={{
          backgroundColor: 'var(--bg-canvas)',
          borderColor: 'var(--border-strong)',
          boxShadow: 'var(--shadow-modal)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top bar */}
        <div
          className="px-2.5 sm:px-4 py-1.5 border-b flex items-center justify-between gap-2 shrink-0"
          style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
        >
          <div className="min-w-0 flex-1">
            <ArticleActionsBar
              article={article}
              showExtracted={showExtracted}
              extracting={extracting}
              onToggleRead={onToggleRead}
              onToggleStar={onToggleStar}
              onToggleReadLater={onToggleReadLater}
              onToggleExtract={onToggleExtract}
              onOpenTags={onOpenTags}
              onOpenOriginal={onOpenOriginal}
              onMarkAboveRead={onMarkAboveRead}
              onMarkBelowRead={onMarkBelowRead}
            />
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => handlePrev(false)}
              disabled={!hasPrev}
              title="Previous article (k)"
              className="touch-icon-btn min-w-10 min-h-10 sm:min-w-0 sm:min-h-0 p-2 sm:p-1.5 rounded-md hover:bg-[var(--bg-hover)] disabled:opacity-30 cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5 sm:w-4 sm:h-4" />
            </button>
            <button
              type="button"
              onClick={() => handleNext(false)}
              disabled={!hasNext}
              title="Next article (j)"
              className="touch-icon-btn min-w-10 min-h-10 sm:min-w-0 sm:min-h-0 p-2 sm:p-1.5 rounded-md hover:bg-[var(--bg-hover)] disabled:opacity-30 cursor-pointer"
            >
              <ChevronRight className="w-5 h-5 sm:w-4 sm:h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Close (Esc)"
              className="touch-icon-btn min-w-10 min-h-10 sm:min-w-0 sm:min-h-0 p-2 sm:p-1.5 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer ml-0.5"
            >
              <X className="w-5 h-5 sm:w-4 sm:h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable body (supports horizontal touch swipe for prev/next) */}
        <div
          ref={bodyRef}
          className="relative flex-1 overflow-y-auto overflow-x-hidden px-4 sm:px-8 pt-4 sm:pt-5 pb-10 sm:pb-7"
          style={{ touchAction: 'pan-y' }}
        >
          {swipeIndicator.direction && (
            <div
              className={`fixed top-1/2 -translate-y-1/2 z-50 pointer-events-none px-2.5 py-1.5 rounded-full border text-xs font-medium inline-flex items-center gap-1 shadow-md transition-colors ${
                swipeIndicator.direction === 'prev' ? 'left-3' : 'right-3'
              }`}
              style={{
                backgroundColor: swipeIndicator.ready ? 'var(--accent)' : 'var(--bg-surface)',
                borderColor: swipeIndicator.ready ? 'var(--accent)' : 'var(--border-strong)',
                color: swipeIndicator.ready ? '#ffffff' : 'var(--text-secondary)',
              }}
            >
              {swipeIndicator.direction === 'prev' ? (
                <>
                  <ChevronLeft className="w-4 h-4" />
                  <span>Previous</span>
                </>
              ) : (
                <>
                  <span>Next</span>
                  <ChevronRight className="w-4 h-4" />
                </>
              )}
            </div>
          )}

          <div ref={swipeContentRef}>
            <div
              key={article.id}
              className={
                navViaSwipeRef.current
                  ? navDirectionRef.current === 'prev'
                    ? 'article-swipe-prev'
                    : 'article-swipe-next'
                  : navDirectionRef.current === 'prev'
                    ? 'article-pane-prev'
                    : 'article-pane-next'
              }
            >
              <ArticleBody
                article={article}
                fontSize={fontSize}
                fontFamily={fontFamily}
                showExtracted={showExtracted}
                extracting={extracting}
                alwaysExtractFeed={alwaysExtractFeed}
                onToggleExtracted={onToggleExtract}
                onToggleAlwaysExtractFeed={onToggleAlwaysExtractFeed}
                onSelectFeed={onSelectFeed}
                onOutboundClick={onOutboundClick}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
