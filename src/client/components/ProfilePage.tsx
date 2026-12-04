import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  Check,
  Copy,
  ExternalLink,
  EyeOff,
  Loader2,
  Plus,
  Rss,
  Settings,
  Star,
} from 'lucide-react';
import type { PublicUserProfile, User } from '../../shared/types';
import { api } from '../api';
import { formatRelativeTime } from '../utils/format';

interface ProfilePageProps {
  handle: string;
  viewer: User | null;
  embedded?: boolean;
  subscribedFeedUrls: Set<string>;
  onFollowFeed: (feedUrl: string, feedId: string) => Promise<boolean>;
  onBackToReader: () => void;
  onOpenSettingsAccount: () => void;
  onGoToHome: () => void;
  onGoToAuth: (mode: 'login' | 'register') => void;
}

export const ProfilePage: React.FC<ProfilePageProps> = ({
  handle,
  viewer,
  embedded = false,
  subscribedFeedUrls,
  onFollowFeed,
  onBackToReader,
  onOpenSettingsAccount,
  onGoToHome,
  onGoToAuth,
}) => {
  const [profile, setProfile] = useState<PublicUserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [followingUrls, setFollowingUrls] = useState<Set<string>>(new Set());
  const [locallyFollowedUrls, setLocallyFollowedUrls] = useState<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setNotFound(false);
    setProfile(null);
    void api
      .getPublicProfile(handle)
      .then((res) => {
        if (cancelled) return;
        setProfile(res.profile);
      })
      .catch(() => {
        if (cancelled) return;
        setNotFound(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [handle]);

  const handleCopyProfileLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handleFollow = async (feedUrl: string, feedId: string) => {
    if (!viewer) {
      onGoToAuth('register');
      return;
    }
    if (followingUrls.has(feedUrl)) return;
    setFollowingUrls((prev) => new Set(prev).add(feedUrl));
    try {
      const ok = await onFollowFeed(feedUrl, feedId);
      if (ok) {
        setLocallyFollowedUrls((prev) => new Set(prev).add(feedUrl));
      }
    } finally {
      setFollowingUrls((prev) => {
        const next = new Set(prev);
        next.delete(feedUrl);
        return next;
      });
    }
  };

  const initials = (profile?.username || handle)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  return (
    <div
      className={
        embedded
          ? 'flex-1 flex flex-col min-w-0 h-full overflow-hidden'
          : 'min-h-[100dvh] flex flex-col'
      }
      style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      {/* Top header: aligned h-12 Stream Header when inside Workspace Frame; standalone bar when public */}
      {embedded ? (
        <header
          data-ui-region="Stream Header"
          data-ui-group="stream"
          className="h-12 px-3 sm:px-4 border-b flex items-center justify-between gap-3 shrink-0"
          style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border)' }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onBackToReader}
              title="Back to reader"
              className="md:hidden touch-icon-btn p-2 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer shrink-0"
              style={{ color: 'var(--text-secondary)' }}
              aria-label="Back to reader"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h1 className="text-[15px] sm:text-base font-semibold tracking-tight truncate">
              {profile ? profile.username : `@${handle}`}
            </h1>
            {profile && (
              <span
                className="hidden sm:inline text-xs font-mono truncate"
                style={{ color: 'var(--text-muted)' }}
              >
                @{profile.handle}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {profile?.isOwner && (
              <button
                type="button"
                onClick={onOpenSettingsAccount}
                className="touch-action-btn px-2.5 py-1.5 md:py-1 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--bg-hover)] cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              >
                <Settings className="w-3.5 h-3.5" />
                <span>Edit profile</span>
              </button>
            )}
          </div>
        </header>
      ) : (
        <header
          className="sticky top-0 z-20 border-b backdrop-blur-sm"
          style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
        >
          <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
            {viewer ? (
              <button
                type="button"
                onClick={onBackToReader}
                className="touch-action-btn px-2.5 py-1.5 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--bg-hover)] cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back to reader</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onGoToHome}
                className="flex items-center gap-2 text-sm font-semibold cursor-pointer"
              >
                <Rss className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                <span>Wellspring Reader</span>
              </button>
            )}

            <div className="flex items-center gap-2">
              {profile?.isOwner && (
                <button
                  type="button"
                  onClick={onOpenSettingsAccount}
                  className="touch-action-btn px-3 py-1.5 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--bg-hover)] cursor-pointer"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <Settings className="w-3.5 h-3.5" />
                  <span>Edit profile</span>
                </button>
              )}
              {!viewer && (
                <button
                  type="button"
                  onClick={() => onGoToAuth('login')}
                  className="touch-action-btn px-3 py-1.5 rounded-md border text-xs font-medium hover:bg-[var(--bg-hover)] cursor-pointer"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                >
                  Sign in
                </button>
              )}
            </div>
          </div>
        </header>
      )}

      {/* Main content */}
      <main
        data-ui-region={embedded ? 'Reading Canvas' : undefined}
        data-ui-group={embedded ? 'stream' : undefined}
        className={embedded ? 'flex-1 min-h-0 overflow-y-auto' : 'flex-1'}
      >
        <div className="max-w-4xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {loading && (
          <div className="py-24 flex items-center justify-center" style={{ color: 'var(--text-muted)' }}>
            <Loader2 className="w-5 h-5 animate-spin" />
          </div>
        )}

        {!loading && notFound && (
          <div
            className="max-w-md mx-auto mt-12 rounded-xl border p-8 text-center space-y-3"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
          >
            <div className="text-lg font-semibold">Profile not found</div>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              There is no public profile at <span className="font-mono">/u/{handle}</span>. The
              handle may not exist or the owner may have set their profile to private.
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={viewer ? onBackToReader : onGoToHome}
                className="touch-action-btn px-4 py-2 rounded-lg text-xs font-medium cursor-pointer"
                style={{ backgroundColor: 'var(--accent)', color: '#ffffff' }}
              >
                {viewer ? 'Back to reader' : 'Go to Wellspring Reader'}
              </button>
            </div>
          </div>
        )}

        {!loading && profile && (
          <div className="space-y-8">
            {profile.isPrivatePreview && (
              <div
                className="rounded-xl border px-4 py-3 flex items-center justify-between gap-3 text-xs"
                style={{
                  backgroundColor: 'var(--accent-subtle)',
                  borderColor: 'var(--accent)',
                  color: 'var(--text-primary)',
                }}
              >
                <div className="flex items-center gap-2">
                  <EyeOff className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
                  <span>
                    Your profile is currently <strong>private</strong> — only you can see this
                    preview.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onOpenSettingsAccount}
                  className="underline font-medium shrink-0 cursor-pointer"
                  style={{ color: 'var(--accent)' }}
                >
                  Change visibility
                </button>
              </div>
            )}

            {/* Profile Hero Card */}
            <section
              className="rounded-2xl border p-6 sm:p-8"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-5">
                <div className="flex items-start gap-4 min-w-0">
                  <div
                    className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl flex items-center justify-center text-lg sm:text-xl font-bold shrink-0 select-none"
                    style={{
                      backgroundColor: 'var(--accent-subtle)',
                      color: 'var(--accent)',
                    }}
                  >
                    {initials || '@'}
                  </div>
                  <div className="min-w-0 space-y-1.5">
                    <div>
                      <h1 className="text-xl sm:text-2xl font-bold tracking-tight truncate">
                        {profile.username}
                      </h1>
                      <div className="text-sm font-mono" style={{ color: 'var(--text-muted)' }}>
                        @{profile.handle}
                      </div>
                    </div>

                    {profile.bio && (
                      <p
                        className="text-sm leading-relaxed max-w-xl whitespace-pre-line"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {profile.bio}
                      </p>
                    )}

                    {profile.stats && (
                      <div
                        className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-xs"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5" />
                          Joined{' '}
                          {new Date(profile.stats.memberSince).toLocaleDateString(undefined, {
                            month: 'short',
                            year: 'numeric',
                          })}
                        </span>
                        <span className="inline-flex items-center gap-1.5 tabular-nums">
                          <Rss className="w-3.5 h-3.5" />
                          {profile.stats.feedCount.toLocaleString()}{' '}
                          {profile.stats.feedCount === 1 ? 'feed' : 'feeds'}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void handleCopyProfileLink()}
                  className="touch-action-btn px-3 py-1.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--bg-hover)] cursor-pointer self-start shrink-0"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                >
                  {copiedLink ? (
                    <Check className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedLink ? 'Link copied' : 'Share profile'}</span>
                </button>
              </div>
            </section>

            {/* Optional Blogroll Section */}
            {profile.blogroll && (
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold flex items-center gap-2">
                    <Rss className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                    <span>Blogroll</span>
                    <span className="text-xs font-normal" style={{ color: 'var(--text-muted)' }}>
                      ({profile.blogroll.length})
                    </span>
                  </h2>
                </div>

                {profile.blogroll.length === 0 ? (
                  <div
                    className="rounded-xl border p-6 text-xs text-center"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border)',
                      color: 'var(--text-muted)',
                    }}
                  >
                    No feeds in this blogroll yet.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {profile.blogroll.map((feed) => {
                      const alreadyFollowing =
                        subscribedFeedUrls.has(feed.url) || locallyFollowedUrls.has(feed.url);
                      const busy = followingUrls.has(feed.url);
                      return (
                        <div
                          key={feed.feedId}
                          className="rounded-xl border p-4 flex items-start justify-between gap-3"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border)',
                          }}
                        >
                          <div className="flex items-start gap-2.5 min-w-0">
                            {feed.iconUrl ? (
                              <img
                                src={feed.iconUrl}
                                alt=""
                                width={20}
                                height={20}
                                loading="lazy"
                                decoding="async"
                                className="w-5 h-5 rounded-sm shrink-0 mt-0.5 object-cover"
                              />
                            ) : (
                              <Rss
                                className="w-4 h-4 shrink-0 mt-1 opacity-60"
                                style={{ color: 'var(--text-muted)' }}
                              />
                            )}
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex items-center gap-1.5 min-w-0">
                                {feed.siteUrl ? (
                                  <a
                                    href={feed.siteUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-sm font-medium truncate hover:underline hover:text-[var(--accent)]"
                                  >
                                    {feed.title}
                                  </a>
                                ) : (
                                  <span className="text-sm font-medium truncate">{feed.title}</span>
                                )}
                                {feed.folderName && (
                                  <span
                                    className="px-1.5 py-0.5 rounded text-[10px] shrink-0"
                                    style={{
                                      backgroundColor: 'var(--bg-chrome)',
                                      color: 'var(--text-muted)',
                                    }}
                                  >
                                    {feed.folderName}
                                  </span>
                                )}
                              </div>
                              {feed.description && (
                                <p
                                  className="text-xs line-clamp-2"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  {feed.description}
                                </p>
                              )}
                            </div>
                          </div>

                          {!profile.isOwner && (
                            <button
                              type="button"
                              disabled={alreadyFollowing || busy}
                              onClick={() => void handleFollow(feed.url, feed.feedId)}
                              className="touch-action-btn px-2.5 py-1 rounded-md border text-xs font-medium inline-flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-60 hover:bg-[var(--bg-hover)]"
                              style={{
                                backgroundColor: alreadyFollowing
                                  ? 'var(--accent-subtle)'
                                  : 'var(--bg-canvas)',
                                borderColor: alreadyFollowing
                                  ? 'var(--accent)'
                                  : 'var(--border-strong)',
                                color: alreadyFollowing ? 'var(--accent)' : 'var(--text-primary)',
                              }}
                            >
                              {alreadyFollowing ? (
                                <>
                                  <Check className="w-3.5 h-3.5" />
                                  <span>Following</span>
                                </>
                              ) : (
                                <>
                                  <Plus className="w-3.5 h-3.5" />
                                  <span>{busy ? 'Adding…' : 'Follow'}</span>
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            )}

            {/* Optional Starred Articles Section */}
            {profile.starred && (
              <section className="space-y-3">
                <h2 className="text-base font-semibold flex items-center gap-2">
                  <Star className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                  <span>Starred Picks</span>
                  <span className="text-xs font-normal" style={{ color: 'var(--text-muted)' }}>
                    ({profile.starred.length})
                  </span>
                </h2>

                {profile.starred.length === 0 ? (
                  <div
                    className="rounded-xl border p-6 text-xs text-center"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border)',
                      color: 'var(--text-muted)',
                    }}
                  >
                    No starred articles yet.
                  </div>
                ) : (
                  <div
                    className="rounded-xl border divide-y overflow-hidden"
                    style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
                  >
                    {profile.starred.map((art) => (
                      <a
                        key={art.id}
                        href={art.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block p-4 hover:bg-[var(--bg-hover)] transition-colors"
                        style={{ borderColor: 'var(--border)' }}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 space-y-1">
                            <div className="text-sm font-medium leading-snug">{art.title}</div>
                            {art.summary && (
                              <p
                                className="text-xs line-clamp-2 leading-relaxed"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                {art.summary}
                              </p>
                            )}
                            <div
                              className="flex items-center gap-2 text-[11px] pt-0.5"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {art.feedIconUrl && (
                                <img
                                  src={art.feedIconUrl}
                                  alt=""
                                  width={14}
                                  height={14}
                                  loading="lazy"
                                  decoding="async"
                                  className="w-3.5 h-3.5 rounded-sm object-cover"
                                />
                              )}
                              <span className="truncate">{art.feedTitle}</span>
                              <span>·</span>
                              <span>{formatRelativeTime(art.publishedAt)}</span>
                            </div>
                          </div>
                          <ExternalLink
                            className="w-4 h-4 shrink-0 mt-0.5"
                            style={{ color: 'var(--text-muted)' }}
                          />
                        </div>
                      </a>
                    ))}
                  </div>
                )}
              </section>
            )}
          </div>
        )}
        </div>
      </main>
    </div>
  );
};
