import React from 'react';
import { Rss, Star, Bookmark, CheckCircle2, Circle, Inbox, Plus, Clock, ArrowRight } from 'lucide-react';
import { canMarkArticleUnread, type Article, type SidebarSnapshot, type StreamTarget } from '../../shared/types';
import { formatRelativeTime } from '../utils/format';

interface DashboardViewProps {
  sidebar: SidebarSnapshot;
  articles: Article[];
  onNavigate: (stream: StreamTarget) => void;
  onSelectArticle: (index: number) => void;
  onToggleRead: (article: Article) => void;
  onToggleStar: (article: Article) => void;
  onToggleReadLater: (article: Article) => void;
  onOpenAddFeed: () => void;
  onLoadStarterPack: () => void;
  loadingStarter: boolean;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  sidebar,
  articles,
  onNavigate,
  onSelectArticle,
  onToggleRead,
  onToggleStar,
  onToggleReadLater,
  onOpenAddFeed,
  onLoadStarterPack,
  loadingStarter,
}) => {
  const feedsWithUnread = [...sidebar.subscriptions]
    .filter((s) => s.unreadCount > 0)
    .sort((a, b) => b.unreadCount - a.unreadCount);

  if (sidebar.subscriptions.length === 0) {
    return (
      <div className="max-w-xl mx-auto px-6 py-16 text-center">
        <div
          className="w-12 h-12 rounded-xl mx-auto mb-4 flex items-center justify-center text-white"
          style={{ backgroundColor: 'var(--accent)' }}
        >
          <Rss className="w-6 h-6" />
        </div>
        <h2 className="text-xl font-semibold tracking-tight">Your reading room is empty</h2>
        <p className="mt-2 text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
          Subscribe to any RSS/Atom feed or website URL, import an OPML file from another RSS reader,
          or load our curated starter pack to explore all five layouts and keyboard shortcuts immediately.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={onLoadStarterPack}
            disabled={loadingStarter}
            className="px-4 py-2.5 rounded-md text-sm font-medium text-white cursor-pointer disabled:opacity-60"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            {loadingStarter ? 'Subscribing to starter feeds…' : 'Load starter feeds (6 sources)'}
          </button>
          <button
            type="button"
            onClick={onOpenAddFeed}
            className="px-4 py-2.5 rounded-md text-sm font-medium border inline-flex items-center gap-1.5 cursor-pointer hover:bg-[var(--bg-hover)]"
            style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
          >
            <Plus className="w-4 h-4" />
            Add feed or OPML <kbd className="ml-1">a</kbd>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full px-4 sm:px-6 py-6 space-y-8">
      {/* Top summary strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <button
          type="button"
          onClick={() => onNavigate({ type: 'all' })}
          className="p-4 rounded-lg border text-left transition-colors hover:border-[var(--accent)] cursor-pointer"
          style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border)' }}
        >
          <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
            <span>Unread</span>
            <Inbox className="w-4 h-4" style={{ color: 'var(--accent)' }} />
          </div>
          <div className="mt-2 text-2xl font-semibold tabular-nums">{sidebar.counts.allUnread}</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate({ type: 'all' })}
          className="p-4 rounded-lg border text-left transition-colors hover:border-[var(--accent)] cursor-pointer"
          style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border)' }}
        >
          <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
            <span>Last 24h</span>
            <Clock className="w-4 h-4" style={{ color: 'var(--text-muted)' }} />
          </div>
          <div className="mt-2 text-2xl font-semibold tabular-nums">{sidebar.counts.today}</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate({ type: 'read_later' })}
          className="p-4 rounded-lg border text-left transition-colors hover:border-[var(--accent)] cursor-pointer"
          style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border)' }}
        >
          <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
            <span>Read Later</span>
            <Bookmark className="w-4 h-4" style={{ color: 'var(--accent)' }} />
          </div>
          <div className="mt-2 text-2xl font-semibold tabular-nums">{sidebar.counts.readLater}</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate({ type: 'starred' })}
          className="p-4 rounded-lg border text-left transition-colors hover:border-[var(--accent)] cursor-pointer"
          style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border)' }}
        >
          <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
            <span>Starred</span>
            <Star className="w-4 h-4" style={{ color: 'var(--star)' }} />
          </div>
          <div className="mt-2 text-2xl font-semibold tabular-nums">{sidebar.counts.starred}</div>
        </button>

        <button
          type="button"
          onClick={onOpenAddFeed}
          className="p-4 rounded-lg border text-left transition-colors hover:border-[var(--accent)] cursor-pointer"
          style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border)' }}
        >
          <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
            <span>Active feeds</span>
            <Rss className="w-4 h-4" style={{ color: 'var(--text-muted)' }} />
          </div>
          <div className="mt-2 text-2xl font-semibold tabular-nums">{sidebar.subscriptions.length}</div>
        </button>
      </div>

      {/* Unread by source */}
      {feedsWithUnread.length > 0 && (
        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold">Unread by source</h2>
            <button
              type="button"
              onClick={() => onNavigate({ type: 'all' })}
              className="text-xs font-medium inline-flex items-center gap-1 hover:underline cursor-pointer"
              style={{ color: 'var(--accent)' }}
            >
              Read all <ArrowRight className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
            {feedsWithUnread.slice(0, 12).map((sub) => (
              <button
                key={sub.id}
                type="button"
                onClick={() => onNavigate({ type: 'feed', id: sub.feedId })}
                className="px-3.5 py-2.5 rounded-lg border flex items-center justify-between gap-2 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                style={{ borderColor: 'var(--border)' }}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {sub.iconUrl && (
                    <img
                      src={sub.iconUrl}
                      alt=""
                      className="w-4 h-4 rounded-sm shrink-0 object-cover"
                      onError={(e) => {
                        (e.target as HTMLImageElement).style.display = 'none';
                      }}
                    />
                  )}
                  <span className="text-sm truncate font-medium">{sub.title}</span>
                </div>
                <span
                  className="px-2 py-0.5 rounded-full text-xs font-medium tabular-nums shrink-0"
                  style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}
                >
                  {sub.unreadCount}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Latest headlines */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold">Latest from the last 48 hours</h2>
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Press <kbd>g</kbd> then <kbd>a</kbd> for All Articles
          </span>
        </div>
        <div className="rounded-lg border overflow-hidden grid grid-cols-1 xl:grid-cols-2" style={{ borderColor: 'var(--border)' }}>
          {articles.slice(0, 16).map((article, idx) => (
            <div
              key={article.id}
              onClick={() => onSelectArticle(idx)}
              className="w-full px-4 py-3 text-left flex items-center justify-between gap-3 hover:bg-[var(--bg-hover)] cursor-pointer border-b xl:odd:border-r"
              style={{ borderColor: 'var(--border)' }}
            >
              <div className="min-w-0 flex-1">
                <div className="text-xs mb-0.5 flex items-center gap-1.5" style={{ color: 'var(--text-muted)' }}>
                  <span className="font-medium truncate">{article.feedTitle}</span>
                  <span>/</span>
                  <span className="shrink-0">{formatRelativeTime(article.publishedAt)}</span>
                </div>
                <div
                  className={`text-sm truncate ${article.isRead ? 'font-normal' : 'font-semibold'}`}
                  style={{ color: article.isRead ? 'var(--text-read)' : 'var(--text-primary)' }}
                >
                  {article.title}
                </div>
              </div>
              <div
                className="flex items-center gap-0.5 shrink-0"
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
                  className={`touch-icon-btn p-2 sm:p-1.5 rounded-md ${
                    article.isRead && !canMarkArticleUnread(article)
                      ? 'opacity-40 cursor-not-allowed'
                      : 'hover:bg-[var(--bg-hover)] cursor-pointer'
                  }`}
                  style={{ color: article.isRead ? 'var(--text-muted)' : 'var(--accent)' }}
                >
                  {article.isRead ? (
                    <Circle className="w-[18px] h-[18px] sm:w-4 sm:h-4" />
                  ) : (
                    <CheckCircle2 className="w-[18px] h-[18px] sm:w-4 sm:h-4" />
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
              {article.thumbnailUrl && (
                <img
                  src={article.thumbnailUrl}
                  alt=""
                  className="w-14 h-10 rounded object-cover shrink-0 border"
                  style={{ borderColor: 'var(--border)' }}
                  onError={(e) => {
                    (e.target as HTMLImageElement).style.display = 'none';
                  }}
                />
              )}
            </div>
          ))}
          {articles.length === 0 && (
            <div className="xl:col-span-2 p-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
              All caught up for now. Press <kbd>r</kbd> to refresh feeds or <kbd>Shift</kbd>+<kbd>2</kbd> to show read articles.
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
