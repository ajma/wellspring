import React, { useEffect, useRef } from 'react';
import { Star, Bookmark, CheckCircle2, Circle } from 'lucide-react';
import { canMarkArticleUnread } from '../../../shared/types';
import type { ArticleViewCommonProps } from './ListView';
import { formatRelativeTime, getDomain } from '../../utils/format';
import { smoothScrollToElement } from '../../utils/scroll';

export const CardView: React.FC<ArticleViewCommonProps> = ({
  articles,
  selectedIndex,
  onSelectIndex,
  onSelectFeed,
  onToggleRead,
  onToggleStar,
  onToggleReadLater,
  hasMore,
  loadingMore,
  onLoadMore,
}) => {
  const cardRefs = useRef<Map<string, HTMLElement>>(new Map());
  const selectedId = articles[selectedIndex]?.id ?? null;

  useEffect(() => {
    if (!selectedId) return;
    const el = cardRefs.current.get(selectedId);
    if (el) {
      smoothScrollToElement(el, { block: 'nearest', offsetTop: 12, durationMs: 170 });
    }
  }, [selectedId]);

  return (
    <div className="p-4 sm:p-6">
      <div className="grid grid-cols-[repeat(auto-fill,minmax(270px,1fr))] gap-4">
        {articles.map((article, idx) => {
          const isSelected = idx === selectedIndex;
          const domain = getDomain(article.url);

          return (
            <article
              key={article.id}
              data-article-id={article.id}
              ref={(el) => {
                if (el) cardRefs.current.set(article.id, el);
                else cardRefs.current.delete(article.id);
              }}
              onClick={() => onSelectIndex(idx, true)}
              className="rounded-lg border overflow-hidden flex flex-col cursor-pointer transition-[border-color,box-shadow] duration-150 ease-out hover:border-[var(--accent)]"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: isSelected ? 'var(--accent)' : 'var(--border)',
                boxShadow: isSelected ? '0 0 0 2px var(--accent-subtle)' : 'none',
              }}
            >
              {/* 16:9 media area */}
              <div
                className="aspect-[16/9] w-full overflow-hidden border-b relative flex items-center justify-center"
                style={{
                  backgroundColor: 'var(--bg-chrome)',
                  borderColor: 'var(--border)',
                }}
              >
                {article.thumbnailUrl ? (
                  <img
                    src={article.thumbnailUrl}
                    alt=""
                    loading="lazy"
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      (e.target as HTMLImageElement).style.display = 'none';
                    }}
                  />
                ) : (
                  <div className="px-4 text-center">
                    <div
                      className="text-2xl font-semibold tracking-tight opacity-35"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {article.feedTitle.slice(0, 2).toUpperCase()}
                    </div>
                    <div className="text-[11px] mt-1 opacity-60 truncate max-w-[180px]" style={{ color: 'var(--text-muted)' }}>
                      {domain}
                    </div>
                  </div>
                )}

                {!article.isRead && (
                  <span
                    className="absolute top-2.5 left-2.5 w-2.5 h-2.5 rounded-full ring-2 ring-white/80"
                    style={{ backgroundColor: 'var(--accent)' }}
                  />
                )}
              </div>

              <div className="p-3.5 flex-1 flex flex-col">
                <div className="flex items-center gap-1.5 text-[11px] mb-1.5" style={{ color: 'var(--text-muted)' }}>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectFeed?.(article.feedId);
                    }}
                    title={`View all articles from ${article.feedTitle}`}
                    className="inline-flex items-center gap-1.5 min-w-0 hover:underline hover:text-[var(--accent)] cursor-pointer transition-colors"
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
                    <span className="truncate font-medium">{article.feedTitle}</span>
                  </button>
                  <span>/</span>
                  <span className="shrink-0 tabular-nums">{formatRelativeTime(article.publishedAt)}</span>
                </div>

                <h3
                  className={`text-sm leading-snug line-clamp-2 ${article.isRead ? 'font-normal' : 'font-semibold'}`}
                  style={{ color: article.isRead ? 'var(--text-read)' : 'var(--text-primary)' }}
                >
                  {article.title}
                </h3>

                {article.summary && (
                  <p
                    className="mt-1.5 text-xs line-clamp-3 leading-relaxed flex-1"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {article.summary}
                  </p>
                )}

                <div
                  className="mt-3 pt-2.5 border-t flex items-center justify-between"
                  style={{ borderColor: 'var(--border)' }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center gap-1 overflow-hidden">
                    {article.tags.slice(0, 2).map((t) => (
                      <span
                        key={t.id}
                        className="px-1.5 py-0.5 rounded text-[10px] font-medium truncate"
                        style={{ backgroundColor: `${t.color}1A`, color: t.color }}
                      >
                        {t.name}
                      </span>
                    ))}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={article.isRead && !canMarkArticleUnread(article)}
                      onClick={() => onToggleRead(article)}
                      title={
                        article.isRead && !canMarkArticleUnread(article)
                          ? 'Read articles 30 days or older cannot be marked unread'
                          : 'Toggle read (m)'
                      }
                      className={`touch-icon-btn p-2 sm:p-1.5 rounded-md ${
                        article.isRead && !canMarkArticleUnread(article)
                          ? 'opacity-40 cursor-not-allowed'
                          : 'hover:bg-[var(--bg-hover)] cursor-pointer'
                      }`}
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {article.isRead ? (
                        <Circle className="w-[18px] h-[18px] sm:w-4 sm:h-4" />
                      ) : (
                        <CheckCircle2 className="w-[18px] h-[18px] sm:w-4 sm:h-4" style={{ color: 'var(--accent)' }} />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleReadLater(article)}
                      title="Read later (l)"
                      className="touch-icon-btn p-2 sm:p-1.5 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer"
                      style={{ color: article.isReadLater ? 'var(--accent)' : 'var(--text-muted)' }}
                    >
                      <Bookmark className="w-[18px] h-[18px] sm:w-4 sm:h-4" fill={article.isReadLater ? 'currentColor' : 'none'} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleStar(article)}
                      title="Star (f)"
                      className="touch-icon-btn p-2 sm:p-1.5 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer"
                      style={{ color: article.isStarred ? 'var(--star)' : 'var(--text-muted)' }}
                    >
                      <Star className="w-[18px] h-[18px] sm:w-4 sm:h-4" fill={article.isStarred ? 'currentColor' : 'none'} />
                    </button>
                  </div>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {hasMore && (
        <div className="pt-6 text-center">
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
