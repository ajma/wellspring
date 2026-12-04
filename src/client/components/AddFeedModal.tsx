import React, { useEffect, useState } from 'react';
import {
  Rss,
  Upload,
  Sparkles,
  X,
  Check,
  Loader2,
  ArrowUpRight,
  Compass,
  Plus,
  Mail,
  Copy,
  Lock,
  Send,
} from 'lucide-react';
import {
  STARTER_FEEDS,
  getPlanLimits,
  type Folder,
  type NewsletterInbox,
  type PlanTier,
  type SidebarSnapshot,
} from '../../shared/types';
import type { FeedSuggestion } from '../../shared/telemetry';
import { api, isPlanLimitError } from '../api';
import { getDomain } from '../utils/format';

interface AddFeedModalProps {
  plan: PlanTier;
  currentFeedCount: number;
  folders: Folder[];
  onSubscribed: (sidebar: SidebarSnapshot, message: string, feedId?: string) => void;
  onOpenPricing: () => void;
  onClose: () => void;
}

export const AddFeedModal: React.FC<AddFeedModalProps> = ({
  plan,
  currentFeedCount,
  folders,
  onSubscribed,
  onOpenPricing,
  onClose,
}) => {
  const limits = getPlanLimits(plan);
  const atFeedLimit = currentFeedCount >= limits.maxFeeds;
  const [tab, setTab] = useState<'url' | 'newsletter' | 'suggested' | 'starter' | 'opml'>('url');
  const [newsletterLabel, setNewsletterLabel] = useState('');
  const [createdInbox, setCreatedInbox] = useState<NewsletterInbox | null>(null);
  const [copiedNewsletter, setCopiedNewsletter] = useState(false);
  const [sendingSample, setSendingSample] = useState(false);
  const [suggestions, setSuggestions] = useState<FeedSuggestion[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [followingUrl, setFollowingUrl] = useState<string | null>(null);
  const [followedUrls, setFollowedUrls] = useState<Set<string>>(() => new Set());
  const [url, setUrl] = useState('');
  const [folderId, setFolderId] = useState<string>('');
  const [newFolderName, setNewFolderName] = useState('');
  const [customTitle, setCustomTitle] = useState('');
  const [selectedStarters, setSelectedStarters] = useState<Set<string>>(
    () => new Set(STARTER_FEEDS.map((f) => f.url))
  );
  const [opmlText, setOpmlText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorIsPlanLimit, setErrorIsPlanLimit] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (tab !== 'suggested') return;
    let active = true;
    setLoadingSuggestions(true);
    void api
      .getFeedSuggestions(12)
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
  }, [tab]);

  const handleFollowSuggestion = async (item: FeedSuggestion) => {
    if (followingUrl || followedUrls.has(item.feedUrl)) return;
    setFollowingUrl(item.feedUrl);
    setError(null);
    setErrorIsPlanLimit(false);
    try {
      const res = await api.subscribeFeed({ url: item.feedUrl });
      setFollowedUrls((prev) => new Set(prev).add(item.feedUrl));
      onSubscribed(
        res.sidebar,
        `Subscribed to ${res.title} (${res.newArticlesCount} new articles)`,
        res.feedId
      );
    } catch (err) {
      setErrorIsPlanLimit(isPlanLimitError(err));
      setError(err instanceof Error ? err.message : 'Failed to subscribe.');
    } finally {
      setFollowingUrl(null);
    }
  };

  const handleSubscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim()) return;
    setBusy(true);
    setError(null);
    setErrorIsPlanLimit(false);
    try {
      const res = await api.subscribeFeed({
        url: url.trim(),
        folderId: folderId || null,
        newFolderName: !folderId && newFolderName.trim() ? newFolderName.trim() : null,
        customTitle: customTitle.trim() || null,
      });
      onSubscribed(
        res.sidebar,
        `Subscribed to ${res.title} (${res.newArticlesCount} new articles)`,
        res.feedId
      );
      onClose();
    } catch (err) {
      setErrorIsPlanLimit(isPlanLimitError(err));
      setError(err instanceof Error ? err.message : 'Failed to subscribe.');
    } finally {
      setBusy(false);
    }
  };

  const handleStarterPack = async () => {
    if (selectedStarters.size === 0) return;
    setBusy(true);
    setError(null);
    setErrorIsPlanLimit(false);
    try {
      const res = await api.subscribeStarterPack(Array.from(selectedStarters));
      const okCount = res.results.filter((r) => r.ok).length;
      onSubscribed(res.sidebar, `Added ${okCount} starter feed${okCount === 1 ? '' : 's'}`);
      onClose();
    } catch (err) {
      setErrorIsPlanLimit(isPlanLimitError(err));
      setError(err instanceof Error ? err.message : 'Failed to add starter feeds.');
    } finally {
      setBusy(false);
    }
  };

  const handleOpmlFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setOpmlText(text);
  };

  const handleCreateNewsletter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newsletterLabel.trim()) return;
    setBusy(true);
    setError(null);
    setErrorIsPlanLimit(false);
    try {
      const res = await api.createNewsletter({
        label: newsletterLabel.trim(),
        folderId: folderId || null,
        newFolderName: !folderId && newFolderName.trim() ? newFolderName.trim() : null,
      });
      setCreatedInbox(res.inbox);
      onSubscribed(
        res.sidebar,
        `Created newsletter address for ${res.inbox.label}`,
        res.inbox.feedId
      );
      try {
        await navigator.clipboard.writeText(res.inbox.address);
        setCopiedNewsletter(true);
      } catch {
        // Ignore clipboard denial
      }
    } catch (err) {
      setErrorIsPlanLimit(isPlanLimitError(err));
      setError(err instanceof Error ? err.message : 'Failed to create newsletter address.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendSampleNewsletter = async () => {
    if (!createdInbox || sendingSample) return;
    setSendingSample(true);
    setError(null);
    try {
      const res = await api.sendTestNewsletter(createdInbox.id);
      if (res.inbox) setCreatedInbox(res.inbox);
      onSubscribed(res.sidebar, `Delivered sample issue to ${createdInbox.label}`, createdInbox.feedId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send sample issue.');
    } finally {
      setSendingSample(false);
    }
  };

  const handleOpmlImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!opmlText.trim()) return;
    setBusy(true);
    setError(null);
    setErrorIsPlanLimit(false);
    try {
      const res = await api.importOpml(opmlText);
      const skippedNote =
        res.skippedByPlanLimit && res.skippedByPlanLimit > 0
          ? ` (${res.skippedByPlanLimit} skipped — ${limits.name} limit is ${limits.maxFeeds.toLocaleString()})`
          : '';
      onSubscribed(
        res.sidebar,
        res.remainingUnfetched > 0
          ? `Imported ${res.imported} feeds${skippedNote} — syncing remaining ${res.remainingUnfetched} in background…`
          : `Imported ${res.imported} feeds from OPML${skippedNote}`
      );
      onClose();
    } catch (err) {
      setErrorIsPlanLimit(isPlanLimitError(err));
      setError(err instanceof Error ? err.message : 'OPML import failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/50"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[88dvh] flex flex-col rounded-2xl border overflow-hidden"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-strong)',
          boxShadow: 'var(--shadow-modal)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="px-6 py-4 border-b flex items-center justify-between gap-4 shrink-0"
          style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Rss className="w-[18px] h-[18px] shrink-0" style={{ color: 'var(--accent)' }} />
            <h2 className="text-base font-semibold truncate">Add Subscriptions</h2>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <div
              className="hidden sm:flex items-center gap-2 text-xs tabular-nums"
              style={{ color: atFeedLimit ? 'var(--danger)' : 'var(--text-muted)' }}
            >
              <span>
                {currentFeedCount.toLocaleString()} / {limits.maxFeeds.toLocaleString()} feeds ({limits.name})
              </span>
              {plan !== 'pro' && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenPricing();
                  }}
                  className="font-medium inline-flex items-center gap-0.5 hover:underline cursor-pointer"
                  style={{ color: 'var(--accent)' }}
                >
                  <span>Upgrade</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close dialog"
              className="touch-icon-btn p-2 sm:p-1.5 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <X className="w-5 h-5 sm:w-4 sm:h-4" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div
          className="px-6 border-b flex items-center gap-6 text-[13px] font-medium overflow-x-auto shrink-0"
          style={{ borderColor: 'var(--border)' }}
        >
          {[
            { id: 'url' as const, label: 'Feed URL', Icon: Rss },
            { id: 'newsletter' as const, label: 'Newsletter', Icon: Mail },
            { id: 'suggested' as const, label: 'Suggested', Icon: Compass },
            { id: 'starter' as const, label: 'Starter Pack', Icon: Sparkles },
            { id: 'opml' as const, label: 'Import OPML', Icon: Upload },
          ].map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                setError(null);
              }}
              className="py-3 border-b-2 inline-flex items-center gap-2 cursor-pointer transition-colors whitespace-nowrap shrink-0"
              style={{
                borderColor: tab === id ? 'var(--accent)' : 'transparent',
                color: tab === id ? 'var(--accent)' : 'var(--text-muted)',
              }}
            >
              <Icon className="w-4 h-4" />
              {label}
            </button>
          ))}
        </div>

        {/* Scrollable body */}
        <div className="p-6 overflow-y-auto flex-1 min-h-0">
          {/* Mobile quota line OR limit-reached warning banner */}
          {(atFeedLimit || plan !== 'pro') && (
            <div
              className={`${atFeedLimit ? 'flex' : 'flex sm:hidden'} mb-5 px-3.5 py-2.5 rounded-lg border items-center justify-between gap-2 text-xs`}
              style={{
                backgroundColor: atFeedLimit ? 'rgba(220, 38, 38, 0.06)' : 'var(--bg-chrome)',
                borderColor: atFeedLimit ? 'var(--danger)' : 'var(--border)',
                color: atFeedLimit ? 'var(--danger)' : 'var(--text-secondary)',
              }}
            >
              <span className="tabular-nums">
                {atFeedLimit
                  ? `Feed limit reached: ${currentFeedCount.toLocaleString()} / ${limits.maxFeeds.toLocaleString()} feeds (${limits.name})`
                  : `${currentFeedCount.toLocaleString()} / ${limits.maxFeeds.toLocaleString()} feeds used (${limits.name})`}
              </span>
              {plan !== 'pro' && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenPricing();
                  }}
                  className="font-medium inline-flex items-center gap-0.5 hover:underline cursor-pointer shrink-0"
                  style={{ color: 'var(--accent)' }}
                >
                  <span>Upgrade</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          {tab === 'newsletter' && (
            !limits.allowNewsletters ? (
              <div
                className="rounded-xl border p-5 space-y-4"
                style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
              >
                <div className="flex items-start gap-3.5">
                  <div
                    className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                    style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}
                  >
                    <Lock className="w-4 h-4" />
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold">Newsletter-to-RSS Inbox</span>
                      <span
                        className="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide"
                        style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}
                      >
                        Pro
                      </span>
                    </div>
                    <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      Get unlimited dedicated email addresses that route Substack, Ghost, Beehiiv, and
                      any email newsletter straight into your Wellspring feeds — with open-tracking
                      pixels stripped automatically.
                    </p>
                  </div>
                </div>
                <div className="flex justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="touch-action-btn px-4 py-2 rounded-lg text-xs font-medium border cursor-pointer hover:bg-[var(--bg-hover)]"
                    style={{ borderColor: 'var(--border-strong)' }}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenPricing();
                    }}
                    className="touch-action-btn px-4 py-2 rounded-lg text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer hover:opacity-90"
                    style={{ backgroundColor: 'var(--accent)' }}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Upgrade to Pro</span>
                  </button>
                </div>
              </div>
            ) : createdInbox ? (
              <div className="space-y-5">
                <div
                  className="rounded-xl border p-5 space-y-3.5"
                  style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
                >
                  <div className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--accent)' }}>
                    <Check className="w-4 h-4" />
                    <span>Newsletter feed created — {createdInbox.label}</span>
                  </div>
                  <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    Subscribe to your newsletter using this dedicated email address. Every issue arrives
                    directly in this feed with tracking pixels removed.
                  </p>
                  <div
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border"
                    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-strong)' }}
                  >
                    <code className="text-xs font-mono truncate select-all" style={{ color: 'var(--text-primary)' }}>
                      {createdInbox.address}
                    </code>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(createdInbox.address).then(() => {
                          setCopiedNewsletter(true);
                          window.setTimeout(() => setCopiedNewsletter(false), 2000);
                        });
                      }}
                      className="px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                      style={{
                        backgroundColor: copiedNewsletter ? 'var(--accent-subtle)' : 'var(--bg-chrome)',
                        color: copiedNewsletter ? 'var(--accent)' : 'var(--text-secondary)',
                      }}
                    >
                      {copiedNewsletter ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedNewsletter ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                </div>

                {error && (
                  <div
                    className="text-xs px-3.5 py-2.5 rounded-lg border"
                    style={{ color: 'var(--danger)', borderColor: 'var(--danger)' }}
                  >
                    {error}
                  </div>
                )}

                <div
                  className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t"
                  style={{ borderColor: 'var(--border)' }}
                >
                  <button
                    type="button"
                    disabled={sendingSample}
                    onClick={() => void handleSendSampleNewsletter()}
                    className="touch-action-btn px-3.5 py-2 rounded-lg text-xs font-medium border inline-flex items-center gap-1.5 cursor-pointer hover:bg-[var(--bg-hover)] disabled:opacity-50"
                    style={{ borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }}
                  >
                    {sendingSample ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    <span>Send sample issue</span>
                  </button>

                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setCreatedInbox(null);
                        setNewsletterLabel('');
                        setCopiedNewsletter(false);
                        setError(null);
                      }}
                      className="touch-action-btn px-4 py-2 rounded-lg text-xs font-medium border cursor-pointer hover:bg-[var(--bg-hover)]"
                      style={{ borderColor: 'var(--border-strong)' }}
                    >
                      Create another
                    </button>
                    <button
                      type="button"
                      onClick={onClose}
                      className="touch-action-btn px-5 py-2 rounded-lg text-xs font-medium text-white cursor-pointer hover:opacity-90"
                      style={{ backgroundColor: 'var(--accent)' }}
                    >
                      Done
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <form onSubmit={handleCreateNewsletter} className="space-y-5">
                <div>
                  <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                    Newsletter name
                  </label>
                  <input
                    type="text"
                    autoFocus
                    required
                    maxLength={80}
                    value={newsletterLabel}
                    onChange={(e) => setNewsletterLabel(e.target.value)}
                    placeholder="e.g. Stratechery, Pragmatic Engineer, Weekly Digests"
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border outline-none focus:border-[var(--accent)]"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <p className="text-xs mt-1.5 leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                    Generates a private, dedicated email address that delivers incoming emails straight into this feed.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                      Folder (optional)
                    </label>
                    <select
                      value={folderId}
                      onChange={(e) => setFolderId(e.target.value)}
                      className="w-full px-3 py-2.5 text-sm rounded-lg border outline-none"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <option value="">No folder (top-level)</option>
                      {folders.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.icon ? `${f.icon} ${f.name}` : f.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                      Or create new folder
                    </label>
                    <input
                      type="text"
                      disabled={Boolean(folderId)}
                      value={newFolderName}
                      onChange={(e) => setNewFolderName(e.target.value)}
                      placeholder="e.g. Newsletters"
                      className="w-full px-3.5 py-2.5 text-sm rounded-lg border outline-none disabled:opacity-50"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </div>
                </div>

                {error && (
                  <div
                    className="text-xs px-3.5 py-2.5 rounded-lg border flex items-center justify-between gap-2"
                    style={{ color: 'var(--danger)', borderColor: 'var(--danger)' }}
                  >
                    <span>{error}</span>
                    {errorIsPlanLimit && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenPricing();
                        }}
                        className="font-semibold underline shrink-0 cursor-pointer"
                        style={{ color: 'var(--accent)' }}
                      >
                        View plans
                      </button>
                    )}
                  </div>
                )}

                <div
                  className="flex justify-end gap-2.5 pt-4 border-t"
                  style={{ borderColor: 'var(--border)' }}
                >
                  <button
                    type="button"
                    onClick={onClose}
                    className="touch-action-btn px-4 py-2 rounded-lg text-xs font-medium border cursor-pointer hover:bg-[var(--bg-hover)]"
                    style={{ borderColor: 'var(--border-strong)' }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={busy || atFeedLimit || !newsletterLabel.trim()}
                    className="touch-action-btn px-5 py-2 rounded-lg text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer hover:opacity-90 disabled:opacity-50"
                    style={{ backgroundColor: 'var(--accent)' }}
                  >
                    {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Mail className="w-3.5 h-3.5" />}
                    <span>Generate address</span>
                  </button>
                </div>
              </form>
            )
          )}

          {tab === 'url' && (
            <form onSubmit={handleSubscribe} className="space-y-5">
              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                  Feed or website URL
                </label>
                <input
                  type="text"
                  autoFocus
                  required
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://blog.cloudflare.com or https://hnrss.org/frontpage"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border outline-none focus:border-[var(--accent)]"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
                <p className="text-xs mt-1.5 leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  Supports RSS 2.0, Atom, JSON Feed, and automatic feed discovery from normal website URLs.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                    Folder (optional)
                  </label>
                  <select
                    value={folderId}
                    onChange={(e) => setFolderId(e.target.value)}
                    className="w-full px-3 py-2.5 text-sm rounded-lg border outline-none"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <option value="">No folder (top-level)</option>
                    {folders.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.icon ? `${f.icon} ${f.name}` : f.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                    Or create new folder
                  </label>
                  <input
                    type="text"
                    disabled={Boolean(folderId)}
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                    placeholder="e.g. Engineering"
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border outline-none disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                  Custom name (optional)
                </label>
                <input
                  type="text"
                  value={customTitle}
                  onChange={(e) => setCustomTitle(e.target.value)}
                  placeholder="Leave blank to use feed title"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border outline-none"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              {error && (
                <div className="text-xs px-3.5 py-2.5 rounded-lg border flex items-center justify-between gap-2" style={{ color: 'var(--danger)', borderColor: 'var(--danger)' }}>
                  <span>{error}</span>
                  {errorIsPlanLimit && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenPricing();
                      }}
                      className="font-semibold underline shrink-0 cursor-pointer"
                      style={{ color: 'var(--accent)' }}
                    >
                      View plans
                    </button>
                  )}
                </div>
              )}

              <div
                className="flex justify-end gap-2.5 pt-4 border-t"
                style={{ borderColor: 'var(--border)' }}
              >
                <button
                  type="button"
                  onClick={onClose}
                  className="touch-action-btn px-4 py-2 rounded-lg text-xs font-medium border cursor-pointer hover:bg-[var(--bg-hover)]"
                  style={{ borderColor: 'var(--border-strong)' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="touch-action-btn px-5 py-2 rounded-lg text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 hover:opacity-90"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                  {busy ? 'Discovering & fetching…' : 'Subscribe'}
                </button>
              </div>
            </form>
          )}

          {tab === 'starter' && (
            <div className="space-y-4">
              <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                Pick curated feeds to subscribe and fetch live articles right away:
              </p>

              <div className="space-y-2.5 max-h-[360px] overflow-y-auto pr-1">
                {STARTER_FEEDS.map((feed) => {
                  const checked = selectedStarters.has(feed.url);
                  return (
                    <button
                      key={feed.url}
                      type="button"
                      onClick={() => {
                        setSelectedStarters((prev) => {
                          const next = new Set(prev);
                          if (next.has(feed.url)) next.delete(feed.url);
                          else next.add(feed.url);
                          return next;
                        });
                      }}
                      className="w-full p-3.5 rounded-xl border flex items-start gap-3.5 text-left cursor-pointer hover:bg-[var(--bg-hover)] transition-colors"
                      style={{
                        borderColor: checked ? 'var(--accent)' : 'var(--border)',
                        backgroundColor: checked ? 'var(--bg-selected)' : 'transparent',
                      }}
                    >
                      <div
                        className="w-4 h-4 mt-0.5 rounded border flex items-center justify-center shrink-0"
                        style={{
                          backgroundColor: checked ? 'var(--accent)' : 'transparent',
                          borderColor: checked ? 'var(--accent)' : 'var(--border-strong)',
                        }}
                      >
                        {checked && <Check className="w-3 h-3 text-white" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-sm font-medium truncate">{feed.title}</span>
                          <span
                            className="text-[11px] px-2 py-0.5 rounded-md shrink-0"
                            style={{ backgroundColor: 'var(--bg-chrome)', color: 'var(--text-muted)' }}
                          >
                            {feed.folder}
                          </span>
                        </div>
                        <div className="text-xs mt-1 leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                          {feed.description}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {error && (
                <div className="text-xs px-3.5 py-2.5 rounded-lg border flex items-center justify-between gap-2" style={{ color: 'var(--danger)', borderColor: 'var(--danger)' }}>
                  <span>{error}</span>
                  {errorIsPlanLimit && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenPricing();
                      }}
                      className="font-semibold underline shrink-0 cursor-pointer"
                      style={{ color: 'var(--accent)' }}
                    >
                      View plans
                    </button>
                  )}
                </div>
              )}

              <div
                className="flex justify-end gap-2.5 pt-4 border-t"
                style={{ borderColor: 'var(--border)' }}
              >
                <button
                  type="button"
                  onClick={onClose}
                  className="touch-action-btn px-4 py-2 rounded-lg text-xs font-medium border cursor-pointer hover:bg-[var(--bg-hover)]"
                  style={{ borderColor: 'var(--border-strong)' }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleStarterPack}
                  disabled={busy || selectedStarters.size === 0}
                  className="touch-action-btn px-5 py-2 rounded-lg text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 hover:opacity-90"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                  {busy ? 'Subscribing…' : `Subscribe to ${selectedStarters.size} feeds`}
                </button>
              </div>
            </div>
          )}

          {tab === 'suggested' && (
            <div className="space-y-4">
              <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                Sites recommended based on reader overlap, reading time, and popular open-web feeds.
              </p>

              {error && (
                <div
                  className="text-xs px-3.5 py-2.5 rounded-lg border flex items-center justify-between gap-2"
                  style={{ color: 'var(--danger)', borderColor: 'var(--danger)' }}
                >
                  <span>{error}</span>
                  {errorIsPlanLimit && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenPricing();
                      }}
                      className="font-semibold underline shrink-0 cursor-pointer"
                      style={{ color: 'var(--accent)' }}
                    >
                      View plans
                    </button>
                  )}
                </div>
              )}

              {loadingSuggestions ? (
                <div className="py-12 flex items-center justify-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Loading suggestions…</span>
                </div>
              ) : suggestions.length === 0 ? (
                <div className="py-12 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                  You’re already following all suggested feeds right now.
                </div>
              ) : (
                <div className="max-h-[360px] overflow-y-auto space-y-2.5 pr-1">
                  {suggestions.map((site) => {
                    const isBusy = followingUrl === site.feedUrl;
                    const isFollowed = followedUrls.has(site.feedUrl);
                    const domain = getDomain(site.siteUrl || site.feedUrl);
                    return (
                      <div
                        key={site.feedUrl}
                        className="p-3.5 rounded-xl border flex items-center justify-between gap-4"
                        style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border)' }}
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="text-sm font-semibold truncate">{site.title}</div>
                          <div className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>
                            {domain ? `${domain} · ` : ''}
                            {site.reason}
                          </div>
                          {site.description && (
                            <div
                              className="text-xs pt-0.5 line-clamp-1"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              {site.description}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={isBusy || isFollowed}
                          onClick={() => void handleFollowSuggestion(site)}
                          className="touch-action-btn px-3.5 py-2 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-70 hover:bg-[var(--bg-hover)]"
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
                    );
                  })}
                </div>
              )}

              <div
                className="flex justify-end pt-4 border-t"
                style={{ borderColor: 'var(--border)' }}
              >
                <button
                  type="button"
                  onClick={onClose}
                  className="touch-action-btn px-4 py-2 rounded-lg text-xs font-medium border cursor-pointer hover:bg-[var(--bg-hover)]"
                  style={{ borderColor: 'var(--border-strong)' }}
                >
                  Done
                </button>
              </div>
            </div>
          )}

          {tab === 'opml' && (
            <form onSubmit={handleOpmlImport} className="space-y-5">
              <div>
                <label className="block text-xs font-medium mb-2" style={{ color: 'var(--text-secondary)' }}>
                  Upload OPML file (.opml or .xml)
                </label>
                <input
                  type="file"
                  accept=".opml,.xml,text/xml,application/xml"
                  onChange={handleOpmlFile}
                  className="block w-full text-xs file:mr-3 file:py-2 file:px-3.5 file:rounded-lg file:border file:text-xs file:font-medium file:cursor-pointer"
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                  Or paste OPML XML
                </label>
                <textarea
                  rows={7}
                  value={opmlText}
                  onChange={(e) => setOpmlText(e.target.value)}
                  placeholder='<opml version="2.0">...</opml>'
                  className="w-full px-3.5 py-2.5 text-xs font-mono rounded-lg border outline-none focus:border-[var(--accent)]"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              {error && (
                <div className="text-xs px-3.5 py-2.5 rounded-lg border flex items-center justify-between gap-2" style={{ color: 'var(--danger)', borderColor: 'var(--danger)' }}>
                  <span>{error}</span>
                  {errorIsPlanLimit && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenPricing();
                      }}
                      className="font-semibold underline shrink-0 cursor-pointer"
                      style={{ color: 'var(--accent)' }}
                    >
                      View plans
                    </button>
                  )}
                </div>
              )}

              <div
                className="flex justify-end gap-2.5 pt-4 border-t"
                style={{ borderColor: 'var(--border)' }}
              >
                <button
                  type="button"
                  onClick={onClose}
                  className="touch-action-btn px-4 py-2 rounded-lg text-xs font-medium border cursor-pointer hover:bg-[var(--bg-hover)]"
                  style={{ borderColor: 'var(--border-strong)' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy || !opmlText.trim()}
                  className="touch-action-btn px-5 py-2 rounded-lg text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 hover:opacity-90"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                  {busy ? 'Importing…' : 'Import OPML'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
