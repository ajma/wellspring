import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Star, Bookmark, CheckCircle2, Circle, ExternalLink } from 'lucide-react';
import { canMarkArticleUnread, type Article, type FontFamily, type ListDensity } from '../../../shared/types';
import { formatRelativeTime } from '../../utils/format';
import { smoothScrollToElement } from '../../utils/scroll';
import { ArticleActionsBar } from '../ArticleActionsBar';
import { ArticleBody } from '../ArticleBody';

export interface ArticleViewCommonProps {
  articles: Article[];
  selectedIndex: number;
  expandedArticleId: string | null;
  fontSize: number;
  fontFamily: FontFamily;
  listDensity: ListDensity;
  columnListWidth: number;
  onChangeColumnListWidth: (width: number) => void;
  extractedIds: Set<string>;
  extractingId: string | null;
  autoExtractFeedIds: Set<string>;
  onToggleFeedAlwaysExtract: (feedId: string) => void;
  onSelectFeed?: (feedId: string) => void;
  readingPaneRef?: React.RefObject<HTMLDivElement | null>;
  onSelectIndex: (index: number, open: boolean) => void;
  onToggleExpand: (index: number) => void;
  onToggleRead: (article: Article) => void;
  onToggleStar: (article: Article) => void;
  onToggleReadLater: (article: Article) => void;
  onToggleExtract: (article: Article) => void;
  onOpenTags: (article: Article) => void;
  onOpenOriginal: (article: Article) => void;
  onTrackOutboundClick?: (article: Article) => void;
  onMarkAboveRead: (index: number) => void;
  onMarkBelowRead: (index: number) => void;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
}

interface ExpandableArticlePanelProps {
  open: boolean;
  animateClose: boolean;
  onCloseFinished: () => void;
  children: React.ReactNode;
}

/**
 * Zero-re-render, DOM-driven height accordion panel.
 * Re-renders from marking read, starring, or extracting full text never re-trigger the animation.
 */
const ExpandableArticlePanel: React.FC<ExpandableArticlePanelProps> = ({
  open,
  animateClose,
  onCloseFinished,
  children,
}) => {
  const outerRef = useRef<HTMLDivElement | null>(null);
  const innerRef = useRef<HTMLDivElement | null>(null);
  const onCloseFinishedRef = useRef(onCloseFinished);
  onCloseFinishedRef.current = onCloseFinished;

  useLayoutEffect(() => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!outer || !inner) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const maxAnimH = Math.max(300, Math.round(window.innerHeight * 0.85));

    let fallbackTimer: number | null = null;
    const cleanupListener = (fn: (e: TransitionEvent) => void) => {
      outer.removeEventListener('transitionend', fn);
      if (fallbackTimer !== null) {
        window.clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
    };

    if (open) {
      if (reduced) {
        outer.style.transition = '';
        outer.style.height = 'auto';
        outer.style.opacity = '1';
        outer.style.overflow = 'visible';
        return;
      }

      const targetH = Math.min(inner.scrollHeight, maxAnimH);
      outer.style.transition = 'none';
      outer.style.overflow = 'hidden';
      outer.style.height = '0px';
      outer.style.opacity = '0';
      // Synchronous reflow so browser commits starting frame
      void outer.getBoundingClientRect();

      outer.style.transition =
        'height 210ms cubic-bezier(0.22, 1, 0.36, 1), opacity 170ms ease-out';
      outer.style.height = `${targetH}px`;
      outer.style.opacity = '1';

      const finishOpen = () => {
        outer.style.transition = '';
        outer.style.height = 'auto';
        outer.style.overflow = 'visible';
      };

      const onEnd = (e: TransitionEvent) => {
        if (e.target !== outer || e.propertyName !== 'height') return;
        cleanupListener(onEnd);
        finishOpen();
      };

      outer.addEventListener('transitionend', onEnd);
      fallbackTimer = window.setTimeout(() => {
        cleanupListener(onEnd);
        finishOpen();
      }, 260);

      return () => cleanupListener(onEnd);
    }

    if (animateClose) {
      if (reduced) {
        onCloseFinishedRef.current();
        return;
      }

      const startH = Math.min(
        outer.getBoundingClientRect().height || inner.scrollHeight,
        maxAnimH
      );
      outer.style.transition = 'none';
      outer.style.overflow = 'hidden';
      outer.style.height = `${startH}px`;
      outer.style.opacity = '1';
      void outer.getBoundingClientRect();

      outer.style.transition =
        'height 170ms cubic-bezier(0.4, 0, 0.2, 1), opacity 130ms ease-in';
      outer.style.height = '0px';
      outer.style.opacity = '0';

      const onEnd = (e: TransitionEvent) => {
        if (e.target !== outer || e.propertyName !== 'height') return;
        cleanupListener(onEnd);
        onCloseFinishedRef.current();
      };

      outer.addEventListener('transitionend', onEnd);
      fallbackTimer = window.setTimeout(() => {
        cleanupListener(onEnd);
        onCloseFinishedRef.current();
      }, 210);

      return () => cleanupListener(onEnd);
    }
  }, [open, animateClose]);

  return (
    <div ref={outerRef}>
      <div ref={innerRef}>{children}</div>
    </div>
  );
};

export const ListView: React.FC<ArticleViewCommonProps> = ({
  articles,
  selectedIndex,
  expandedArticleId,
  fontSize,
  fontFamily,
  listDensity,
  extractedIds,
  extractingId,
  autoExtractFeedIds,
  onToggleFeedAlwaysExtract,
  onSelectFeed,
  onToggleExpand,
  onTrackOutboundClick,
  onToggleRead,
  onToggleStar,
  onToggleReadLater,
  onToggleExtract,
  onOpenTags,
  onOpenOriginal,
  onMarkAboveRead,
  onMarkBelowRead,
  hasMore,
  loadingMore,
  onLoadMore,
}) => {
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const articlesRef = useRef(articles);
  articlesRef.current = articles;

  const selectedId = articles[selectedIndex]?.id ?? null;
  const prevExpandedRef = useRef<string | null>(expandedArticleId);
  const [closingId, setClosingId] = useState<string | null>(null);

  // Only runs when expandedArticleId actually changes (never on read/star/extract updates)
  useEffect(() => {
    const prev = prevExpandedRef.current;
    prevExpandedRef.current = expandedArticleId;
    if (prev && prev !== expandedArticleId) {
      if (!expandedArticleId) {
        setClosingId(prev);
        return;
      }
      const list = articlesRef.current;
      const prevIdx = list.findIndex((a) => a.id === prev);
      const nextIdx = list.findIndex((a) => a.id === expandedArticleId);
      // If the previously expanded article is BELOW the newly opened one, fold it shut smoothly
      if (prevIdx > nextIdx && nextIdx !== -1) {
        setClosingId(prev);
        return;
      }
    }
    setClosingId(null);
  }, [expandedArticleId]);

  useLayoutEffect(() => {
    if (!selectedId) return;
    const el = rowRefs.current.get(selectedId);
    if (!el) return;
    if (expandedArticleId === selectedId) {
      smoothScrollToElement(el, { block: 'start', offsetTop: 0, durationMs: 180 });
    } else {
      smoothScrollToElement(el, { block: 'nearest', offsetTop: 4, durationMs: 140 });
    }
  }, [selectedId, expandedArticleId]);

  const rowHeightClass =
    listDensity === 'ultra' ? 'py-1 text-xs' : listDensity === 'compact' ? 'py-1.5 text-[13px]' : 'py-2.5 text-[13.5px]';

  return (
    <div className="divide-y pb-[40vh]" style={{ borderColor: 'var(--border)' }}>
      {articles.map((article, idx) => {
        const isSelected = idx === selectedIndex;
        const isExpanded = expandedArticleId === article.id;
        const isClosing = closingId === article.id && !isExpanded;
        const showPanel = isExpanded || isClosing;
        const showExtracted = extractedIds.has(article.id);
        const extracting = extractingId === article.id;

        return (
          <div
            key={article.id}
            data-article-id={article.id}
            ref={(el) => {
              if (el) rowRefs.current.set(article.id, el);
              else rowRefs.current.delete(article.id);
            }}
            className="border-b transition-[background-color,border-color] duration-150 ease-out"
            style={{
              borderColor: 'var(--border)',
              borderLeft: isSelected ? '3px solid var(--accent)' : '3px solid transparent',
              backgroundColor: isExpanded
                ? 'var(--bg-canvas)'
                : isSelected
                ? 'var(--bg-active-row)'
                : 'var(--bg-canvas)',
            }}
          >
            {/* Compact row (2-line mobile, single-line desktop) */}
            <div
              onClick={() => onToggleExpand(idx)}
              className={`px-3 sm:px-4 cursor-pointer select-none transition-colors duration-150 hover:bg-[var(--bg-hover)] ${rowHeightClass}`}
            >
              {/* Mobile touch-friendly layout (< sm) */}
              <div className="sm:hidden py-1.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectFeed?.(article.feedId);
                    }}
                    title={`View all articles from ${article.feedTitle}`}
                    className="flex items-center gap-1.5 min-w-0 text-left hover:underline hover:text-[var(--accent)] cursor-pointer transition-colors"
                  >
                    {article.feedIconUrl && (
                      <img
                        src={article.feedIconUrl}
                        alt=""
                        className="w-4 h-4 rounded-sm shrink-0 object-cover"
                        onError={(e) => {
                          (e.target as HTMLImageElement).style.display = 'none';
                        }}
                      />
                    )}
                    <span
                      className="truncate font-medium"
                      style={{ color: article.isRead ? 'var(--text-read)' : 'var(--text-secondary)' }}
                    >
                      {article.feedTitle}
                    </span>
                  </button>
                  <span className="shrink-0 tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    {formatRelativeTime(article.publishedAt)}
                  </span>
                </div>
                <div
                  className={`text-[15px] leading-snug line-clamp-2 ${article.isRead ? 'font-normal' : 'font-semibold'}`}
                  style={{ color: article.isRead ? 'var(--text-read)' : 'var(--text-primary)' }}
                >
                  {article.title}
                </div>
                <div
                  className="flex items-center gap-1 -ml-2 pt-0.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    disabled={article.isRead && !canMarkArticleUnread(article)}
                    onClick={() => onToggleRead(article)}
                    title={
                      article.isRead && !canMarkArticleUnread(article)
                        ? 'Read articles 30 days or older cannot be marked unread'
                        : article.isRead
                          ? 'Mark unread (m)'
                          : 'Mark read (m)'
                    }
                    className={`touch-icon-btn min-w-10 min-h-10 p-2 rounded-md ${
                      article.isRead && !canMarkArticleUnread(article)
                        ? 'opacity-40 cursor-not-allowed'
                        : 'hover:bg-[var(--bg-hover)] cursor-pointer'
                    }`}
                    style={{ color: article.isRead ? 'var(--text-muted)' : 'var(--accent)' }}
                  >
                    {article.isRead ? <Circle className="w-[18px] h-[18px]" /> : <CheckCircle2 className="w-[18px] h-[18px]" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleStar(article)}
                    title="Star (f)"
                    className="touch-icon-btn min-w-10 min-h-10 p-2 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer"
                    style={{ color: article.isStarred ? 'var(--star)' : 'var(--text-muted)' }}
                  >
                    <Star className="w-[18px] h-[18px]" fill={article.isStarred ? 'currentColor' : 'none'} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleReadLater(article)}
                    title="Read later (l)"
                    className="touch-icon-btn min-w-10 min-h-10 p-2 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer"
                    style={{ color: article.isReadLater ? 'var(--accent)' : 'var(--text-muted)' }}
                  >
                    <Bookmark className="w-[18px] h-[18px]" fill={article.isReadLater ? 'currentColor' : 'none'} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenOriginal(article)}
                    title="Open original (v)"
                    className="touch-icon-btn min-w-10 min-h-10 p-2 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer ml-auto"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <ExternalLink className="w-[18px] h-[18px]" />
                  </button>
                </div>
              </div>

              {/* Desktop single-line compact layout (sm+) */}
              <div className="hidden sm:flex items-center gap-2">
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
                  className={`shrink-0 p-0.5 rounded transition-transform duration-150 ${
                    article.isRead && !canMarkArticleUnread(article)
                      ? 'opacity-35 cursor-not-allowed'
                      : 'hover:bg-[var(--bg-hover)] cursor-pointer active:scale-90'
                  }`}
                  style={{ color: article.isRead ? 'var(--text-muted)' : 'var(--accent)' }}
                >
                  {article.isRead ? <Circle className="w-4 h-4 opacity-60" /> : <CheckCircle2 className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleStar(article);
                  }}
                  title="Star (f)"
                  className="shrink-0 p-0.5 rounded hover:bg-[var(--bg-hover)] cursor-pointer transition-transform duration-150 active:scale-90"
                  style={{ color: article.isStarred ? 'var(--star)' : 'var(--text-muted)' }}
                >
                  <Star className="w-4 h-4" fill={article.isStarred ? 'currentColor' : 'none'} />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleReadLater(article);
                  }}
                  title="Read later (l)"
                  className="shrink-0 p-0.5 rounded hover:bg-[var(--bg-hover)] cursor-pointer transition-transform duration-150 active:scale-90"
                  style={{ color: article.isReadLater ? 'var(--accent)' : 'var(--text-muted)' }}
                >
                  <Bookmark className="w-4 h-4" fill={article.isReadLater ? 'currentColor' : 'none'} />
                </button>

                {/* Feed source */}
                <div className="w-28 md:w-32 lg:w-36 shrink-0 flex items-center min-w-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectFeed?.(article.feedId);
                    }}
                    title={`View all articles from ${article.feedTitle}`}
                    className="inline-flex items-center gap-1.5 min-w-0 max-w-full text-left hover:underline hover:text-[var(--accent)] cursor-pointer transition-colors"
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
                    <span
                      className="truncate text-xs"
                      style={{ color: article.isRead ? 'var(--text-read)' : 'var(--text-secondary)' }}
                    >
                      {article.feedTitle}
                    </span>
                  </button>
                </div>

                {/* Headline + inline snippet */}
                <div className="flex-1 min-w-0 flex items-baseline gap-2 truncate">
                  <span
                    className={`truncate transition-colors duration-150 ${article.isRead ? 'font-normal' : 'font-semibold'}`}
                    style={{ color: article.isRead ? 'var(--text-read)' : 'var(--text-primary)' }}
                  >
                    {article.title}
                  </span>
                  {article.summary && (
                    <span className="hidden md:inline truncate text-xs" style={{ color: 'var(--text-muted)' }}>
                      — {article.summary}
                    </span>
                  )}
                </div>

                {/* Tags */}
                {article.tags.length > 0 && (
                  <div className="flex items-center gap-1 shrink-0">
                    {article.tags.slice(0, 2).map((t) => (
                      <span
                        key={t.id}
                        className="px-1.5 py-0.5 rounded text-[10px] font-medium"
                        style={{ backgroundColor: `${t.color}1C`, color: t.color }}
                      >
                        {t.name}
                      </span>
                    ))}
                  </div>
                )}

                {/* External link quick icon */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenOriginal(article);
                  }}
                  title="Open original (v)"
                  className="inline-flex shrink-0 p-1 rounded opacity-40 hover:opacity-100 cursor-pointer"
                >
                  <ExternalLink className="w-4 h-4" />
                </button>

                {/* Relative date */}
                <span
                  className="w-12 text-right shrink-0 text-xs tabular-nums"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {formatRelativeTime(article.publishedAt)}
                </span>
              </div>
            </div>

            {/* Inline expanded article body with smooth DOM-driven height accordion */}
            {showPanel && (
              <ExpandableArticlePanel
                open={isExpanded}
                animateClose={isClosing}
                onCloseFinished={() => setClosingId((curr) => (curr === article.id ? null : curr))}
              >
                <div
                  className="border-t"
                  style={{
                    borderColor: 'var(--border)',
                    backgroundColor: 'var(--bg-canvas)',
                  }}
                >
                  <div
                    className="px-3 sm:px-6 py-1.5 border-b"
                    style={{
                      borderColor: 'var(--border)',
                      backgroundColor: 'var(--bg-chrome)',
                    }}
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
                  <div className="w-full px-4 sm:px-6 lg:px-8 pt-3.5 sm:pt-4 pb-5 sm:pb-6">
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
                </div>
              </ExpandableArticlePanel>
            )}
          </div>
        );
      })}

      {hasMore && (
        <div className="py-5 text-center">
          <button
            type="button"
            onClick={onLoadMore}
            disabled={loadingMore}
            className="px-4 py-2 text-xs font-medium rounded-md border hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-50"
            style={{ borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }}
          >
            {loadingMore ? 'Loading more articles…' : 'Load more articles'}
          </button>
        </div>
      )}
    </div>
  );
};
