import React, { useEffect, useRef } from 'react';
import { Star, Bookmark, CheckCircle2, Circle, ExternalLink } from 'lucide-react';
import { canMarkArticleUnread } from '../../../shared/types';
import type { ArticleViewCommonProps } from './ListView';
import { formatRelativeTime } from '../../utils/format';
import { smoothScrollToElement } from '../../utils/scroll';

export const MagazineView: React.FC<ArticleViewCommonProps> = ({
  articles,
  selectedIndex,
  onSelectIndex,
  onSelectFeed,
  onToggleRead,
  onToggleStar,
  onToggleReadLater,
  onOpenOriginal,
  hasMore,
  loadingMore,
  onLoadMore,
}) => {
  const rowRefs = useRef<Map<string, HTMLElement>>(new Map());
  const selectedId = articles[selectedIndex]?.id ?? null;

  useEffect(() => {
    if (!selectedId) return;
    const el = rowRefs.current.get(selectedId);
    if (el) {
      smoothScrollToElement(el, { block: 'nearest', offsetTop: 12, durationMs: 170 });
    }
  }, [selectedId]);

  return (
    <div className="w-full px-4 sm:px-6 py-4">
      <div className="divide-y" style={{ borderColor: 'var(--border)' }}>
        {articles.map((article, idx) => {
          const isSelected = idx === selectedIndex;

          return (
            <article
              key={article.id}
              data-article-id={article.id}
              ref={(el) => {
                if (el) rowRefs.current.set(article.id, el);
                else rowRefs.current.delete(article.id);
              }}
              onClick={() => onSelectIndex(idx, true)}
              className="py-4 px-3 -mx-3 rounded-lg cursor-pointer transition-[background-color,border-color] duration-150 ease-out hover:bg-[var(--bg-hover)] flex gap-4 sm:gap-5 items-start"
              style={{
                borderLeft: isSelected ? '3px solid var(--accent)' : '3px solid transparent',
                backgroundColor: isSelected ? 'var(--bg-active-row)' : 'transparent',
              }}
            >
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 text-xs mb-1.5" style={{ color: 'var(--text-muted)' }}>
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
                    className="inline-flex items-center gap-1.5 font-medium hover:underline hover:text-[var(--accent)] cursor-pointer transition-colors"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {article.feedIconUrl && (
                      <img
                        src={article.feedIconUrl}
                        alt=""
                        className="w-3.5 h-3.5 rounded-sm object-cover shrink-0"
                        onError={(e) => {
                          (e.target as HTMLImageElement).style.display = 'none';
                        }}
                      />
                    )}
                    <span>{article.feedTitle}</span>
                  </button>
                  {article.author && (
                    <>
                      <span>/</span>
                      <span className="truncate max-w-[160px]">{article.author}</span>
                    </>
                  )}
                  <span>/</span>
                  <span className="tabular-nums">{formatRelativeTime(article.publishedAt)}</span>
                </div>

                <h3
                  className={`text-base sm:text-[17px] leading-snug ${article.isRead ? 'font-normal' : 'font-semibold'}`}
                  style={{ color: article.isRead ? 'var(--text-read)' : 'var(--text-primary)' }}
                >
                  {article.title}
                </h3>

                {article.summary && (
                  <p
                    className="mt-1.5 text-sm leading-relaxed line-clamp-2 sm:line-clamp-3"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {article.summary}
                  </p>
                )}

                <div
                  className="mt-2.5 flex items-center gap-1.5 -ml-1.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    disabled={article.isRead && !canMarkArticleUnread(article)}
                    onClick={() => onToggleRead(article)}
                    title={
                      article.isRead && !canMarkArticleUnread(article)
                        ? 'Read articles 30 days or older cannot be marked unread'
                        : 'Toggle read (m)'
                    }
                    className={`touch-icon-btn p-2 sm:p-1.5 rounded-md text-xs ${
                      article.isRead && !canMarkArticleUnread(article)
                        ? 'opacity-40 cursor-not-allowed'
                        : 'hover:bg-[var(--bg-hover)] cursor-pointer'
                    }`}
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {article.isRead ? <Circle className="w-[18px] h-[18px] sm:w-4 sm:h-4" /> : <CheckCircle2 className="w-[18px] h-[18px] sm:w-4 sm:h-4" style={{ color: 'var(--accent)' }} />}
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleStar(article)}
                    title="Star (f)"
                    className="touch-icon-btn p-2 sm:p-1.5 rounded-md text-xs hover:bg-[var(--bg-hover)] cursor-pointer"
                    style={{ color: article.isStarred ? 'var(--star)' : 'var(--text-muted)' }}
                  >
                    <Star className="w-[18px] h-[18px] sm:w-4 sm:h-4" fill={article.isStarred ? 'currentColor' : 'none'} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleReadLater(article)}
                    title="Read later (l)"
                    className="touch-icon-btn p-2 sm:p-1.5 rounded-md text-xs hover:bg-[var(--bg-hover)] cursor-pointer"
                    style={{ color: article.isReadLater ? 'var(--accent)' : 'var(--text-muted)' }}
                  >
                    <Bookmark className="w-[18px] h-[18px] sm:w-4 sm:h-4" fill={article.isReadLater ? 'currentColor' : 'none'} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenOriginal(article)}
                    title="Open original (v)"
                    className="touch-icon-btn p-2 sm:p-1.5 rounded-md text-xs hover:bg-[var(--bg-hover)] cursor-pointer"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <ExternalLink className="w-[18px] h-[18px] sm:w-4 sm:h-4" />
                  </button>

                  {article.tags.map((t) => (
                    <span
                      key={t.id}
                      className="px-1.5 py-0.5 rounded text-[11px] font-medium"
                      style={{ backgroundColor: `${t.color}1A`, color: t.color }}
                    >
                      {t.name}
                    </span>
                  ))}
                </div>
              </div>

              {article.thumbnailUrl && (
                <img
                  src={article.thumbnailUrl}
                  alt=""
                  loading="lazy"
                  className="w-24 h-20 sm:w-44 sm:h-28 rounded-md object-cover shrink-0 border"
                  style={{ borderColor: 'var(--border)' }}
                  onError={(e) => {
                    (e.target as HTMLImageElement).style.display = 'none';
                  }}
                />
              )}
            </article>
          );
        })}
      </div>

      {hasMore && (
        <div className="py-5 text-center">
          <button
            type="button"
            onClick={onLoadMore}
            disabled={loadingMore}
            className="px-4 py-2 text-xs font-medium rounded-md border hover:bg-[var(--bg-hover)] cursor-pointer"
            style={{ borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }}
          >
            {loadingMore ? 'Loading more…' : 'Load more articles'}
          </button>
        </div>
      )}
    </div>
  );
};
