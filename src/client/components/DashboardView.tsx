import React, { useCallback, useEffect, useState } from 'react';
import {
  Rss,
  Star,
  Bookmark,
  CheckCircle2,
  Circle,
  Inbox,
  Plus,
  Clock,
  ArrowRight,
  Flame,
  Compass,
  ExternalLink,
  Check,
  Loader2,
} from 'lucide-react';
import { canMarkArticleUnread, type Article, type SidebarSnapshot, type StreamTarget } from '../../shared/types';
import type { FeedSuggestion, PopularArticle, PopularWindow } from '../../shared/telemetry';
import { api } from '../api';
import { formatRelativeTime, getDomain } from '../utils/format';

function formatReadDuration(seconds: number): string {
  if (seconds < 5) return '';
  if (seconds < 60) return `${seconds}s avg read`;
  const mins = Math.floor(seconds / 60);
  const rem = seconds % 60;
  return rem >= 10 ? `${mins}m ${rem}s avg read` : `${mins}m avg read`;
}

interface DashboardViewProps {
  sidebar: SidebarSnapshot;
  articles: Article[];
  onNavigate: (stream: StreamTarget) => void;
  onSelectArticle: (index: number) => void;
  onOpenPopularArticle: (article: PopularArticle) => void;
  onFollowFeed: (feedUrl: string, feedId: string | null) => Promise<boolean>;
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
  onOpenPopularArticle,
  onFollowFeed,
  onToggleRead,
  onToggleStar,
  onToggleReadLater,
  onOpenAddFeed,
  onLoadStarterPack,
  loadingStarter,
}) => {
  const [popularWindow, setPopularWindow] = useState<PopularWindow>('7d');
  const [popularArticles, setPopularArticles] = useState<PopularArticle[]>([]);
  const [loadingPopular, setLoadingPopular] = useState(true);
  const [suggestions, setSuggestions] = useState<FeedSuggestion[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(true);
  const [followingUrls, setFollowingUrls] = useState<Set<string>>(() => new Set());
  const [followedUrls, setFollowedUrls] = useState<Set<string>>(() => new Set());

  const feedsWithUnread = [...sidebar.subscriptions]
    .filter((s) => s.unreadCount > 0)
    .sort((a, b) => b.unreadCount - a.unreadCount);

  useEffect(() => {
    let active = true;
    setLoadingPopular(true);
    void api
      .getPopularArticles(popularWindow, 8)
      .then((res) => {
        if (active) setPopularArticles(res.articles);
      })
      .catch(() => {
        if (active) setPopularArticles([]);
      })
      .finally(() => {
        if (active) setLoadingPopular(false);
      });
    return () => {
      active = false;
    };
  }, [popularWindow]);

  const loadSuggestions = useCallback(() => {
    let active = true;
    setLoadingSuggestions(true);
    void api
      .getFeedSuggestions(8)
      .then((res) => {
        if (active) setSuggestions(res.suggestions);
      })
      .catch(() => {
        if (active) setSuggestions([]);
      })
      .finally(() => {
        if (active) setLoadingSuggestions(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    void sidebar.subscriptions.length;
    return loadSuggestions();
  }, [loadSuggestions, sidebar.subscriptions.length]);

  const handleFollow = async (feedUrl: string, feedId: string | null) => {
    if (followingUrls.has(feedUrl) || followedUrls.has(feedUrl)) return;
    setFollowingUrls((prev) => new Set(prev).add(feedUrl));
    try {
      const ok = await onFollowFeed(feedUrl, feedId);
      if (ok) {
        setFollowedUrls((prev) => new Set(prev).add(feedUrl));
      }
    } finally {
      setFollowingUrls((prev) => {
        const next = new Set(prev);
        next.delete(feedUrl);
        return next;
      });
    }
  };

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
          or load our curated starter pack to explore all five layouts
          <span className="hidden md:inline"> and keyboard shortcuts</span> immediately.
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
            <span>Add feed or OPML</span>
            <kbd className="hidden md:inline-flex ml-1">a</kbd>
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
          <span className="hidden md:inline text-xs" style={{ color: 'var(--text-muted)' }}>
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
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onNavigate({ type: 'feed', id: article.feedId });
                    }}
                    title={`View all articles from ${article.feedTitle}`}
                    className="inline-flex items-center gap-1.5 min-w-0 font-medium hover:underline hover:text-[var(--accent)] cursor-pointer transition-colors"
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
                    <span className="truncate">{article.feedTitle}</span>
                  </button>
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
              <span className="hidden md:inline">
                All caught up for now. Press <kbd>r</kbd> to refresh feeds or <kbd>Shift</kbd>+<kbd>2</kbd> to show read articles.
              </span>
              <span className="md:hidden">
                All caught up for now. Tap refresh to check for new posts.
              </span>
            </div>
          )}
        </div>
      </section>

      {/* Popular articles powered by ANALYTICS_DB telemetry */}
      <section>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <Flame className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <h2 className="text-sm font-semibold">Popular articles</h2>
          </div>
          <div
            className="flex p-0.5 rounded-md border text-xs"
            style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
          >
            {(['24h', '7d', '30d'] as PopularWindow[]).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setPopularWindow(w)}
                className="px-2 py-0.5 rounded font-medium cursor-pointer"
                style={{
                  backgroundColor: popularWindow === w ? 'var(--bg-canvas)' : 'transparent',
                  color: popularWindow === w ? 'var(--accent)' : 'var(--text-muted)',
                }}
              >
                {w}
              </button>
            ))}
          </div>
        </div>

        {loadingPopular ? (
          <div
            className="rounded-lg border p-6 flex items-center justify-center gap-2 text-xs"
            style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
          >
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Loading popular articles…</span>
          </div>
        ) : popularArticles.length === 0 ? (
          <div
            className="rounded-lg border p-6 text-center text-xs"
            style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
          >
            Popular articles will appear here as readers open, click, and spend time reading stories.
          </div>
        ) : (
          <div
            className="rounded-lg border overflow-hidden grid grid-cols-1 xl:grid-cols-2"
            style={{ borderColor: 'var(--border)' }}
          >
            {popularArticles.map((item, idx) => {
              const readLabel = formatReadDuration(item.metrics.avgReadSec);
              const isBusy = followingUrls.has(item.feedUrl);
              const isNowFollowed = item.isSubscribed || followedUrls.has(item.feedUrl);
              return (
                <div
                  key={item.articleId}
                  onClick={() => onOpenPopularArticle(item)}
                  className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[var(--bg-hover)] cursor-pointer border-b xl:odd:border-r"
                  style={{ borderColor: 'var(--border)' }}
                >
                  <div className="min-w-0 flex-1">
                    <div
                      className="text-xs mb-0.5 flex flex-wrap items-center gap-1.5"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <span
                        className="font-semibold tabular-nums"
                        style={{ color: 'var(--accent)' }}
                      >
                        #{idx + 1}
                      </span>
                      <span className="font-medium truncate max-w-[160px]">{item.feedTitle}</span>
                      <span>·</span>
                      <span className="tabular-nums">
                        {item.metrics.uniqueReaders}{' '}
                        {item.metrics.uniqueReaders === 1 ? 'reader' : 'readers'}
                      </span>
                      {readLabel && (
                        <>
                          <span>·</span>
                          <span className="tabular-nums">{readLabel}</span>
                        </>
                      )}
                      {item.metrics.outboundClicks > 0 && (
                        <>
                          <span>·</span>
                          <span className="tabular-nums">
                            {item.metrics.outboundClicks}{' '}
                            {item.metrics.outboundClicks === 1 ? 'click' : 'clicks'}
                          </span>
                        </>
                      )}
                    </div>
                    <div className="text-sm font-semibold truncate">{item.title}</div>
                  </div>

                  <div
                    className="flex items-center gap-1.5 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {!isNowFollowed && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleFollow(item.feedUrl, item.feedId)}
                        className="px-2 py-1 rounded-md border text-xs font-medium inline-flex items-center gap-1 hover:bg-[var(--bg-canvas)] cursor-pointer disabled:opacity-60"
                        style={{ borderColor: 'var(--border-strong)', color: 'var(--accent)' }}
                        title={`Follow ${item.feedTitle}`}
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Plus className="w-3.5 h-3.5" />
                        )}
                        <span>Follow</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenPopularArticle(item)}
                      className="touch-icon-btn p-2 sm:p-1.5 rounded-md hover:bg-[var(--bg-canvas)] cursor-pointer"
                      style={{ color: 'var(--text-muted)' }}
                      title={item.isSubscribed ? 'Read article' : 'Open article'}
                    >
                      <ExternalLink className="w-[18px] h-[18px] sm:w-4 sm:h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Suggested sites to follow */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Compass className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <h2 className="text-sm font-semibold">Suggested sites to follow</h2>
          </div>
          <button
            type="button"
            onClick={onOpenAddFeed}
            className="text-xs font-medium inline-flex items-center gap-1 hover:underline cursor-pointer"
            style={{ color: 'var(--accent)' }}
          >
            <span>Add custom feed</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        {loadingSuggestions ? (
          <div
            className="rounded-lg border p-6 flex items-center justify-center gap-2 text-xs"
            style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
          >
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Finding site suggestions…</span>
          </div>
        ) : suggestions.length === 0 ? (
          <div
            className="rounded-lg border p-6 text-center text-xs"
            style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
          >
            You’re already following all suggested feeds right now.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {suggestions.map((site) => {
              const isBusy = followingUrls.has(site.feedUrl);
              const isFollowed = followedUrls.has(site.feedUrl);
              const domain = getDomain(site.siteUrl || site.feedUrl);
              return (
                <div
                  key={site.feedUrl}
                  className="p-3.5 rounded-lg border flex flex-col justify-between gap-3"
                  style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border)' }}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      {site.iconUrl ? (
                        <img
                          src={site.iconUrl}
                          alt=""
                          className="w-4 h-4 rounded-sm shrink-0 object-cover"
                          onError={(e) => {
                            (e.target as HTMLImageElement).style.display = 'none';
                          }}
                        />
                      ) : (
                        <Rss className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
                      )}
                      <span className="text-sm font-semibold truncate">{site.title}</span>
                    </div>
                    {domain && (
                      <div className="text-[11px] truncate mt-0.5" style={{ color: 'var(--text-muted)' }}>
                        {domain}
                      </div>
                    )}
                    {site.description && (
                      <p
                        className="text-xs mt-1.5 line-clamp-2 leading-relaxed"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {site.description}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t" style={{ borderColor: 'var(--border)' }}>
                    <span className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                      {site.reason}
                    </span>
                    <button
                      type="button"
                      disabled={isBusy || isFollowed}
                      onClick={() => void handleFollow(site.feedUrl, site.feedId)}
                      className="px-2.5 py-1 rounded-md border text-xs font-medium inline-flex items-center gap-1 cursor-pointer shrink-0 disabled:opacity-70 hover:bg-[var(--bg-hover)]"
                      style={{
                        borderColor: isFollowed ? 'var(--accent)' : 'var(--border-strong)',
                        backgroundColor: isFollowed ? 'var(--accent-subtle)' : 'var(--bg-surface)',
                        color: isFollowed ? 'var(--accent)' : 'var(--text-primary)',
                      }}
                    >
                      {isBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : isFollowed ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Plus className="w-3.5 h-3.5" />
                      )}
                      <span>{isFollowed ? 'Following' : 'Follow'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
