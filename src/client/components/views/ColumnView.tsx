import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Star, Bookmark, CheckCircle2, Circle, BookOpen } from 'lucide-react';
import { canMarkArticleUnread } from '../../../shared/types';
import type { ArticleViewCommonProps } from './ListView';
import { formatRelativeTime } from '../../utils/format';
import { smoothScrollToElement } from '../../utils/scroll';
import { ArticleActionsBar } from '../ArticleActionsBar';
import { ArticleBody } from '../ArticleBody';

const DEFAULT_LIST_WIDTH = 400;
const MIN_LIST_WIDTH = 260;
const MIN_READING_WIDTH = 360;
const MAX_LIST_WIDTH = 760;

export const ColumnView: React.FC<ArticleViewCommonProps> = ({
  articles,
  selectedIndex,
  fontSize,
  fontFamily,
  columnListWidth,
  onChangeColumnListWidth,
  extractedIds,
  extractingId,
  autoExtractFeedIds,
  onToggleFeedAlwaysExtract,
  onSelectFeed,
  readingPaneRef,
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
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const activeArticle = articles[selectedIndex] ?? articles[0] ?? null;
  const activeId = activeArticle?.id ?? null;
  const prevIndexRef = useRef<number>(selectedIndex);
  const direction = selectedIndex < prevIndexRef.current ? 'prev' : 'next';

  const [listWidth, setListWidth] = useState<number>(columnListWidth || DEFAULT_LIST_WIDTH);
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 768px)').matches : true
  );
  const [dragging, setDragging] = useState(false);

  const clampWidth = useCallback((candidate: number) => {
    const containerW = containerRef.current?.getBoundingClientRect().width ?? window.innerWidth;
    const dynamicMax = Math.max(
      MIN_LIST_WIDTH,
      Math.min(MAX_LIST_WIDTH, Math.floor(containerW - MIN_READING_WIDTH))
    );
    return Math.max(MIN_LIST_WIDTH, Math.min(dynamicMax, Math.round(candidate)));
  }, []);

  // Sync from user preferences (e.g. loaded from D1 or synced from another device)
  useEffect(() => {
    if (!dragging) {
      setListWidth(clampWidth(columnListWidth || DEFAULT_LIST_WIDTH));
    }
  }, [columnListWidth, dragging, clampWidth]);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const onMq = () => setIsDesktop(mq.matches);
    const onResize = () => setListWidth((w) => clampWidth(w));
    mq.addEventListener('change', onMq);
    window.addEventListener('resize', onResize);
    return () => {
      mq.removeEventListener('change', onMq);
      window.removeEventListener('resize', onResize);
    };
  }, [clampWidth]);

  const handleDividerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = listWidth;
    setDragging(true);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    let latestW = startW;

    const onMove = (moveEvent: PointerEvent) => {
      const next = clampWidth(startW + (moveEvent.clientX - startX));
      latestW = next;
      setListWidth(next);
    };

    const onUp = () => {
      setDragging(false);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      onChangeColumnListWidth(latestW);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleResetWidth = () => {
    const reset = clampWidth(DEFAULT_LIST_WIDTH);
    setListWidth(reset);
    onChangeColumnListWidth(reset);
  };

  useEffect(() => {
    prevIndexRef.current = selectedIndex;
  }, [selectedIndex]);

  useEffect(() => {
    if (!activeId) return;
    const el = rowRefs.current.get(activeId);
    if (el) {
      smoothScrollToElement(el, { block: 'nearest', offsetTop: 6, durationMs: 160 });
    }
    if (readingPaneRef?.current) {
      readingPaneRef.current.scrollTop = 0;
    }
  }, [activeId, readingPaneRef]);

  return (
    <div ref={containerRef} className="h-full flex overflow-hidden">
      {/* Middle pane: resizable scrollable article list */}
      <div
        className="w-full md:w-auto shrink-0 h-full overflow-y-auto divide-y"
        style={{
          width: isDesktop ? `${listWidth}px` : undefined,
          backgroundColor: 'var(--bg-canvas)',
        }}
      >
        {articles.map((article, idx) => {
          const isSelected = idx === selectedIndex;
          return (
            <div
              key={article.id}
              ref={(el) => {
                if (el) rowRefs.current.set(article.id, el);
                else rowRefs.current.delete(article.id);
              }}
              onClick={() => onSelectIndex(idx, true)}
              className="px-3.5 py-3 cursor-pointer border-b transition-[background-color,border-color] duration-150 ease-out hover:bg-[var(--bg-hover)]"
              style={{
                borderColor: 'var(--border)',
                borderLeft: isSelected ? '3px solid var(--accent)' : '3px solid transparent',
                backgroundColor: isSelected ? 'var(--bg-selected)' : 'transparent',
              }}
            >
              <div className="flex items-center justify-between gap-2 text-[11px] mb-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  {!article.isRead && (
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: 'var(--accent)' }}
                    />
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectFeed?.(article.feedId);
                    }}
                    title={`View all articles from ${article.feedTitle}`}
                    className="inline-flex items-center gap-1.5 min-w-0 text-left hover:underline hover:text-[var(--accent)] cursor-pointer transition-colors"
                  >
                    {article.feedIconUrl && (
                      <img
                        src={article.feedIconUrl}
                        alt=""
                        className="w-3.5 h-3.5 rounded-sm shrink-0 object-cover"
                        onError={(e) => {
                          (e.target as HTMLImageElement).style.display = 'none';
                        }}
                      />
                    )}
                    <span className="truncate font-medium" style={{ color: 'var(--text-muted)' }}>
                      {article.feedTitle}
                    </span>
                  </button>
                </div>
                <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={article.isRead && !canMarkArticleUnread(article)}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleRead(article);
                    }}
                    title={
                      article.isRead && !canMarkArticleUnread(article)
                        ? 'Read articles 30 days or older cannot be marked unread'
                        : article.isRead
                          ? 'Mark unread (m)'
                          : 'Mark read (m)'
                    }
                    className={`touch-icon-btn p-1.5 md:p-1 rounded-md ${
                      article.isRead && !canMarkArticleUnread(article)
                        ? 'opacity-40 cursor-not-allowed'
                        : 'hover:bg-[var(--bg-hover)] cursor-pointer'
                    }`}
                    style={{ color: article.isRead ? 'var(--text-muted)' : 'var(--accent)' }}
                  >
                    {article.isRead ? (
                      <Circle className="w-[18px] h-[18px] md:w-4 md:h-4" />
                    ) : (
                      <CheckCircle2 className="w-[18px] h-[18px] md:w-4 md:h-4" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleReadLater(article);
                    }}
                    title="Read later (l)"
                    className="touch-icon-btn p-2 md:p-1 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer"
                    style={{ color: article.isReadLater ? 'var(--accent)' : 'var(--text-muted)' }}
                  >
                    <Bookmark className="w-[18px] h-[18px] md:w-4 md:h-4" fill={article.isReadLater ? 'currentColor' : 'none'} />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleStar(article);
                    }}
                    title="Star (f)"
                    className="touch-icon-btn p-2 md:p-1 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer"
                    style={{ color: article.isStarred ? 'var(--star)' : 'var(--text-muted)' }}
                  >
                    <Star className="w-[18px] h-[18px] md:w-4 md:h-4" fill={article.isStarred ? 'currentColor' : 'none'} />
                  </button>
                  <span className="tabular-nums ml-1" style={{ color: 'var(--text-muted)' }}>
                    {formatRelativeTime(article.publishedAt)}
                  </span>
                </div>
              </div>

              <div className="flex gap-2.5 items-start">
                <div className="flex-1 min-w-0">
                  <div
                    className={`text-[13.5px] leading-snug line-clamp-2 ${article.isRead ? 'font-normal' : 'font-semibold'}`}
                    style={{ color: article.isRead ? 'var(--text-read)' : 'var(--text-primary)' }}
                  >
                    {article.title}
                  </div>
                  {article.summary && (
                    <p
                      className="mt-1 text-xs line-clamp-2 leading-relaxed"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {article.summary}
                    </p>
                  )}
                </div>
                {article.thumbnailUrl && (
                  <img
                    src={article.thumbnailUrl}
                    alt=""
                    loading="lazy"
                    className="w-14 h-14 rounded object-cover shrink-0 border"
                    style={{ borderColor: 'var(--border)' }}
                    onError={(e) => {
                      (e.target as HTMLImageElement).style.display = 'none';
                    }}
                  />
                )}
              </div>
            </div>
          );
        })}

        {hasMore && (
          <div className="p-4 text-center">
            <button
              type="button"
              onClick={onLoadMore}
              disabled={loadingMore}
              className="px-3 py-1.5 text-xs font-medium rounded border hover:bg-[var(--bg-hover)] cursor-pointer"
              style={{ borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }}
            >
              {loadingMore ? 'Loading…' : 'Load more'}
            </button>
          </div>
        )}
      </div>

      {/* Draggable split divider (desktop) */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize article list"
        title="Drag to resize · Double-click to reset"
        onPointerDown={handleDividerPointerDown}
        onDoubleClick={handleResetWidth}
        className="hidden md:flex w-1.5 -mx-[2px] shrink-0 cursor-col-resize items-stretch justify-center group z-10 relative select-none"
      >
        <div
          className="h-full transition-all duration-150"
          style={{
            width: dragging ? '2px' : '1px',
            backgroundColor: dragging ? 'var(--accent)' : 'var(--border)',
          }}
        />
        <div
          className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-[2px] opacity-0 group-hover:opacity-100 transition-opacity duration-150 pointer-events-none"
          style={{ backgroundColor: 'var(--accent)' }}
        />
      </div>

      {/* Right pane: dedicated reading panel */}
      <div className="hidden md:flex flex-1 min-w-0 flex-col h-full overflow-hidden">
        {activeArticle ? (
          <>
            <div
              className="px-4 sm:px-6 py-1.5 border-b shrink-0"
              style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
            >
              <ArticleActionsBar
                article={activeArticle}
                showExtracted={extractedIds.has(activeArticle.id)}
                extracting={extractingId === activeArticle.id}
                onToggleRead={() => onToggleRead(activeArticle)}
                onToggleStar={() => onToggleStar(activeArticle)}
                onToggleReadLater={() => onToggleReadLater(activeArticle)}
                onToggleExtract={() => onToggleExtract(activeArticle)}
                onOpenTags={() => onOpenTags(activeArticle)}
                onOpenOriginal={() => onOpenOriginal(activeArticle)}
                onMarkAboveRead={() => onMarkAboveRead(Math.max(0, selectedIndex))}
                onMarkBelowRead={() => onMarkBelowRead(Math.max(0, selectedIndex))}
              />
            </div>

            <div ref={readingPaneRef} className="flex-1 overflow-y-auto px-6 lg:px-8 pt-5 pb-8">
              <div
                key={activeArticle.id}
                className={`w-full ${direction === 'prev' ? 'article-pane-prev' : 'article-pane-next'}`}
              >
                <ArticleBody
                  article={activeArticle}
                  fontSize={fontSize}
                  fontFamily={fontFamily}
                  showExtracted={extractedIds.has(activeArticle.id)}
                  extracting={extractingId === activeArticle.id}
                  alwaysExtractFeed={autoExtractFeedIds.has(activeArticle.feedId)}
                  onToggleExtracted={() => onToggleExtract(activeArticle)}
                  onToggleAlwaysExtractFeed={() => onToggleFeedAlwaysExtract(activeArticle.feedId)}
                  onSelectFeed={onSelectFeed}
                  onOutboundClick={() => onTrackOutboundClick?.(activeArticle)}
                />
              </div>
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center" style={{ color: 'var(--text-muted)' }}>
            <BookOpen className="w-10 h-10 mb-3 opacity-35" />
            <p className="text-sm">
              Select an article<span className="hidden md:inline"> or press <kbd>j</kbd></span> to start reading.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
