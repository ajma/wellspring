import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  Lock,
  Mail,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  getPlanLimits,
  type Folder,
  type NewsletterInbox,
  type SidebarSnapshot,
  type User,
} from '../../shared/types';
import { api, isPlanLimitError } from '../api';
import { formatRelativeTime } from '../utils/format';

interface NewsletterSettingsPanelProps {
  user: User;
  isDemoMode: boolean;
  folders: Folder[];
  onSidebarUpdated: (next: SidebarSnapshot) => void;
  onOpenFeed: (feedId: string) => void;
  onOpenPricing: () => void;
  onToast: (message: string) => void;
}

export const NewsletterSettingsPanel: React.FC<NewsletterSettingsPanelProps> = ({
  user,
  isDemoMode,
  folders,
  onSidebarUpdated,
  onOpenFeed,
  onOpenPricing,
  onToast,
}) => {
  const limits = getPlanLimits(user.plan);
  const [loading, setLoading] = useState(true);
  const [inboxes, setInboxes] = useState<NewsletterInbox[]>([]);
  const [domain, setDomain] = useState('wellspring.app');
  const [allowed, setAllowed] = useState(limits.allowNewsletters);
  const [error, setError] = useState<string | null>(null);

  // Create form state
  const [label, setLabel] = useState('');
  const [folderId, setFolderId] = useState('');
  const [newFolderName, setNewFolderName] = useState('');
  const [creating, setCreating] = useState(false);

  // Per-row interactive states
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingLabel, setEditingLabel] = useState('');
  const [confirmAction, setConfirmAction] = useState<{
    id: string;
    type: 'rotate' | 'delete';
  } | null>(null);

  const loadInboxes = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getNewsletters();
      setInboxes(res.inboxes);
      setDomain(res.domain);
      setAllowed(res.allowed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load newsletter addresses.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setAllowed(limits.allowNewsletters);
    void loadInboxes();
  }, [loadInboxes, limits.allowNewsletters]);

  const copyAddress = async (inbox: NewsletterInbox) => {
    try {
      await navigator.clipboard.writeText(inbox.address);
      setCopiedId(inbox.id);
      onToast(`Copied ${inbox.address}`);
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === inbox.id ? null : cur));
      }, 2000);
    } catch {
      onToast('Could not copy address — select and copy manually.');
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim() || creating) return;
    setCreating(true);
    setError(null);
    try {
      const res = await api.createNewsletter({
        label: label.trim(),
        folderId: folderId || null,
        newFolderName: !folderId && newFolderName.trim() ? newFolderName.trim() : null,
      });
      setInboxes((prev) => [res.inbox, ...prev]);
      onSidebarUpdated(res.sidebar);
      setLabel('');
      setNewFolderName('');
      onToast(`Created newsletter address for ${res.inbox.label}`);
      try {
        await navigator.clipboard.writeText(res.inbox.address);
        setCopiedId(res.inbox.id);
        window.setTimeout(() => {
          setCopiedId((cur) => (cur === res.inbox.id ? null : cur));
        }, 2500);
      } catch {
        // Ignore clipboard errors if not permitted
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create newsletter address.';
      setError(msg);
      if (isPlanLimitError(err)) {
        onToast(msg);
      }
    } finally {
      setCreating(false);
    }
  };

  const handleRename = async (inbox: NewsletterInbox) => {
    const trimmed = editingLabel.trim();
    if (!trimmed || trimmed === inbox.label) {
      setEditingId(null);
      return;
    }
    setBusyId(inbox.id);
    try {
      const res = await api.updateNewsletter(inbox.id, { label: trimmed });
      if (res.inbox) {
        setInboxes((prev) => prev.map((i) => (i.id === inbox.id ? res.inbox! : i)));
      }
      onSidebarUpdated(res.sidebar);
      setEditingId(null);
      onToast(`Renamed to ${trimmed}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to rename newsletter');
    } finally {
      setBusyId(null);
    }
  };

  const handleChangeFolder = async (inbox: NewsletterInbox, nextFolderId: string | null) => {
    setBusyId(inbox.id);
    try {
      const res = await api.updateNewsletter(inbox.id, { folderId: nextFolderId });
      if (res.inbox) {
        setInboxes((prev) => prev.map((i) => (i.id === inbox.id ? res.inbox! : i)));
      }
      onSidebarUpdated(res.sidebar);
      onToast('Updated newsletter folder');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to move newsletter');
    } finally {
      setBusyId(null);
    }
  };

  const handleTogglePaused = async (inbox: NewsletterInbox) => {
    setBusyId(inbox.id);
    try {
      const res = await api.updateNewsletter(inbox.id, { paused: !inbox.paused });
      if (res.inbox) {
        setInboxes((prev) => prev.map((i) => (i.id === inbox.id ? res.inbox! : i)));
      }
      onSidebarUpdated(res.sidebar);
      onToast(
        inbox.paused
          ? `Resumed deliveries to ${inbox.label}`
          : `Paused deliveries to ${inbox.label}`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update status');
    } finally {
      setBusyId(null);
    }
  };

  const handleRotate = async (inbox: NewsletterInbox) => {
    setBusyId(inbox.id);
    setConfirmAction(null);
    try {
      const res = await api.rotateNewsletter(inbox.id);
      if (res.inbox) {
        setInboxes((prev) => prev.map((i) => (i.id === inbox.id ? res.inbox! : i)));
        onToast(`Issued a new address for ${inbox.label}`);
      }
      onSidebarUpdated(res.sidebar);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to rotate address');
    } finally {
      setBusyId(null);
    }
  };

  const handleSendSample = async (inbox: NewsletterInbox) => {
    setBusyId(inbox.id);
    try {
      const res = await api.sendTestNewsletter(inbox.id);
      if (res.inbox) {
        setInboxes((prev) => prev.map((i) => (i.id === inbox.id ? res.inbox! : i)));
      }
      onSidebarUpdated(res.sidebar);
      onToast(`Delivered sample issue to ${inbox.label}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to deliver sample issue');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (inbox: NewsletterInbox) => {
    setBusyId(inbox.id);
    setConfirmAction(null);
    try {
      const res = await api.deleteNewsletter(inbox.id);
      setInboxes((prev) => prev.filter((i) => i.id !== inbox.id));
      onSidebarUpdated(res.sidebar);
      onToast(`Removed newsletter address for ${inbox.label}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to delete newsletter');
    } finally {
      setBusyId(null);
    }
  };

  const sortedFolders = [...folders].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));

  return (
    <div className="space-y-5">
      {/* Plan gate card for Free & Plus */}
      {!allowed && (
        <div
          className="rounded-xl border p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
          }}
        >
          <div className="flex items-start gap-3">
            <div
              className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
              style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}
            >
              <Lock className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold">Newsletter-to-RSS Inbox</h3>
                <span
                  className="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide"
                  style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}
                >
                  Pro
                </span>
              </div>
              <p className="text-xs mt-1 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                Generate unlimited dedicated <code className="font-mono">@{domain}</code> email addresses
                that deliver newsletters straight into Wellspring feeds — with tracking pixels stripped,
                full-text search, automation rules, and offline sync.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenPricing}
            className="touch-action-btn px-3.5 py-2 rounded-lg text-xs font-medium text-white inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer hover:opacity-90"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Upgrade to Pro</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Create a new dedicated newsletter address */}
      {allowed && (
        <section
          className="rounded-xl border overflow-hidden"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
        >
          <div
            className="px-5 py-3.5 border-b flex items-center justify-between gap-2"
            style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
          >
            <div className="flex items-center gap-2">
              <Mail className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              <h3 className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
                Create dedicated newsletter address
              </h3>
            </div>
            <span className="text-[11px] font-mono" style={{ color: 'var(--text-muted)' }}>
              *@{domain}
            </span>
          </div>

          <form onSubmit={handleCreate} className="p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="nl-label"
                  className="block text-xs font-medium mb-1"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Newsletter or feed name
                </label>
                <input
                  id="nl-label"
                  type="text"
                  required
                  maxLength={80}
                  disabled={isDemoMode || creating}
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="e.g. Stratechery, Morning Digest, AI Briefs"
                  className="w-full px-3 py-2 text-sm rounded-lg border outline-none focus:border-[var(--accent)] disabled:opacity-60"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              <div>
                <label
                  htmlFor="nl-folder"
                  className="block text-xs font-medium mb-1"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Folder (optional)
                </label>
                <select
                  id="nl-folder"
                  disabled={isDemoMode || creating}
                  value={folderId}
                  onChange={(e) => setFolderId(e.target.value)}
                  className="w-full px-2.5 py-2 text-sm rounded-lg border outline-none disabled:opacity-60"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <option value="">No folder (top-level)</option>
                  {sortedFolders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.icon ? `${f.icon} ${f.name}` : f.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {!folderId && (
              <div className="sm:max-w-xs">
                <label
                  htmlFor="nl-new-folder"
                  className="block text-xs font-medium mb-1"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Or create new folder
                </label>
                <input
                  id="nl-new-folder"
                  type="text"
                  maxLength={60}
                  disabled={isDemoMode || creating}
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="e.g. Newsletters"
                  className="w-full px-3 py-2 text-sm rounded-lg border outline-none focus:border-[var(--accent)] disabled:opacity-60"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-[11px] flex items-center gap-1.5" style={{ color: 'var(--text-muted)' }}>
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                <span>Private to your account · Open-tracking pixels stripped automatically</span>
              </p>
              <button
                type="submit"
                disabled={isDemoMode || creating || !label.trim()}
                className="touch-action-btn px-4 py-2 rounded-lg text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer hover:opacity-90 disabled:opacity-50"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                {creating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                <span>Create address</span>
              </button>
            </div>
          </form>
        </section>
      )}

      {error && (
        <div
          className="rounded-lg border px-4 py-3 text-xs"
          style={{
            backgroundColor: 'rgba(220, 38, 38, 0.08)',
            borderColor: 'var(--danger)',
            color: 'var(--danger)',
          }}
        >
          {error}
        </div>
      )}

      {/* Existing newsletter addresses */}
      <section
        className="rounded-xl border overflow-hidden"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
      >
        <div
          className="px-5 py-3.5 border-b flex items-center justify-between gap-2"
          style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
        >
          <div className="flex items-center gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
              Your newsletter addresses
            </h3>
            <span
              className="px-1.5 py-0.5 rounded text-[10px] font-semibold tabular-nums"
              style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}
            >
              {inboxes.length}
            </span>
          </div>
        </div>

        {loading ? (
          <div className="py-12 flex items-center justify-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
            <Loader2 className="w-4 h-4 animate-spin" />
            Loading newsletter addresses…
          </div>
        ) : inboxes.length === 0 ? (
          <div className="py-12 px-6 text-center">
            <Mail className="w-8 h-8 mx-auto mb-2.5 opacity-30" />
            <p className="text-sm font-medium">No newsletter addresses yet</p>
            <p className="text-xs mt-1 max-w-sm mx-auto leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              {allowed
                ? 'Create a dedicated address above, then use it to subscribe to newsletters on Substack, Ghost, Beehiiv, or any mailing list.'
                : 'Upgrade to Pro to create dedicated email addresses that route newsletters directly into Wellspring feeds.'}
            </p>
          </div>
        ) : (
          <div className="divide-y" style={{ borderColor: 'var(--border)' }}>
            {inboxes.map((inbox) => {
              const isBusy = busyId === inbox.id;
              const isEditing = editingId === inbox.id;
              const isCopied = copiedId === inbox.id;
              const pendingConfirm = confirmAction?.id === inbox.id ? confirmAction.type : null;

              return (
                <div
                  key={inbox.id}
                  className="p-4 sm:px-5 space-y-3 transition-opacity"
                  style={{ borderColor: 'var(--border)', opacity: isBusy ? 0.65 : 1 }}
                >
                  {/* Top row: name + status + folder + open */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <div
                        className="w-7 h-7 rounded-md flex items-center justify-center shrink-0"
                        style={{
                          backgroundColor: inbox.paused ? 'var(--bg-hover)' : 'var(--accent-subtle)',
                          color: inbox.paused ? 'var(--text-muted)' : 'var(--accent)',
                        }}
                      >
                        <Mail className="w-4 h-4" />
                      </div>

                      {isEditing ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void handleRename(inbox);
                          }}
                          className="flex items-center gap-1.5 flex-1 min-w-0"
                        >
                          <input
                            type="text"
                            autoFocus
                            value={editingLabel}
                            onChange={(e) => setEditingLabel(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') {
                                e.stopPropagation();
                                setEditingId(null);
                              }
                            }}
                            className="flex-1 min-w-0 px-2 py-1 rounded border text-xs outline-none"
                            style={{
                              backgroundColor: 'var(--bg-canvas)',
                              borderColor: 'var(--accent)',
                              color: 'var(--text-primary)',
                            }}
                          />
                          <button
                            type="submit"
                            className="p-1.5 rounded text-white cursor-pointer"
                            style={{ backgroundColor: 'var(--accent)' }}
                            title="Save name"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="p-1.5 rounded hover:bg-[var(--bg-hover)] cursor-pointer"
                            style={{ color: 'var(--text-muted)' }}
                            title="Cancel"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </form>
                      ) : (
                        <div className="flex items-center gap-2 min-w-0 flex-wrap">
                          <span className="text-sm font-semibold truncate">{inbox.label}</span>
                          {inbox.paused ? (
                            <span
                              className="px-1.5 py-0.5 rounded text-[10px] font-medium"
                              style={{ backgroundColor: 'var(--bg-hover)', color: 'var(--text-muted)' }}
                            >
                              Paused
                            </span>
                          ) : (
                            <span
                              className="px-1.5 py-0.5 rounded text-[10px] font-medium"
                              style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}
                            >
                              Active
                            </span>
                          )}
                          {inbox.unreadCount > 0 && (
                            <span
                              className="px-1.5 py-0.5 rounded text-[10px] font-semibold tabular-nums"
                              style={{ backgroundColor: 'var(--bg-chrome)', color: 'var(--text-secondary)' }}
                            >
                              {inbox.unreadCount} unread
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap sm:flex-nowrap shrink-0">
                      <select
                        aria-label={`Folder for ${inbox.label}`}
                        disabled={isDemoMode || isBusy}
                        value={inbox.folderId || ''}
                        onChange={(e) => void handleChangeFolder(inbox, e.target.value || null)}
                        className="h-8 px-2 rounded-md border text-xs outline-none cursor-pointer max-w-[155px]"
                        style={{
                          backgroundColor: 'var(--bg-canvas)',
                          borderColor: 'var(--border-strong)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        <option value="">Top level</option>
                        {sortedFolders.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.icon ? `${f.icon} ${f.name}` : f.name}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        onClick={() => onOpenFeed(inbox.feedId)}
                        className="touch-action-btn px-2.5 py-1.5 rounded-md border text-xs font-medium inline-flex items-center gap-1 hover:bg-[var(--bg-hover)] cursor-pointer"
                        style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Open feed</span>
                      </button>
                    </div>
                  </div>

                  {/* Address copy bar */}
                  <div
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border"
                    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border)' }}
                  >
                    <code
                      className="text-xs font-mono truncate select-all"
                      style={{ color: 'var(--text-primary)' }}
                      title={inbox.address}
                    >
                      {inbox.address}
                    </code>
                    <button
                      type="button"
                      onClick={() => void copyAddress(inbox)}
                      className="touch-action-btn px-2.5 py-1 rounded text-xs font-medium inline-flex items-center gap-1 shrink-0 cursor-pointer transition-colors"
                      style={{
                        backgroundColor: isCopied ? 'var(--accent-subtle)' : 'var(--bg-chrome)',
                        color: isCopied ? 'var(--accent)' : 'var(--text-secondary)',
                      }}
                    >
                      {isCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{isCopied ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>

                  {/* Metadata & actions */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px]">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1" style={{ color: 'var(--text-muted)' }}>
                      <span className="tabular-nums">
                        {inbox.emailsReceived} {inbox.emailsReceived === 1 ? 'issue' : 'issues'} received
                      </span>
                      <span
                        className="tabular-nums"
                        style={{
                          color:
                            inbox.emailsToday >= inbox.dailyLimit
                              ? 'var(--danger)'
                              : 'var(--text-muted)',
                        }}
                        title={`Each newsletter feed accepts up to ${inbox.dailyLimit} emails per UTC day`}
                      >
                        · {inbox.emailsToday} / {inbox.dailyLimit} today
                      </span>
                      {inbox.lastEmailAt && (
                        <span>· Last received {formatRelativeTime(inbox.lastEmailAt)} ago</span>
                      )}
                      {inbox.lastSenderEmail && (
                        <span className="truncate max-w-[220px]">· From {inbox.lastSenderEmail}</span>
                      )}
                    </div>

                    <div className="flex items-center gap-1 flex-wrap">
                      {allowed && !inbox.paused && (
                        <button
                          type="button"
                          disabled={isDemoMode || isBusy}
                          onClick={() => void handleSendSample(inbox)}
                          className="touch-action-btn px-2 py-1 rounded hover:bg-[var(--bg-hover)] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          style={{ color: 'var(--accent)' }}
                          title="Deliver a sample issue to verify this newsletter feed"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>Send test issue</span>
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={isDemoMode || isBusy}
                        onClick={() => {
                          setEditingId(inbox.id);
                          setEditingLabel(inbox.label);
                        }}
                        className="touch-action-btn px-2 py-1 rounded hover:bg-[var(--bg-hover)] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        style={{ color: 'var(--text-secondary)' }}
                        title="Rename feed"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Rename</span>
                      </button>

                      <button
                        type="button"
                        disabled={isDemoMode || isBusy}
                        onClick={() => void handleTogglePaused(inbox)}
                        className="touch-action-btn px-2 py-1 rounded hover:bg-[var(--bg-hover)] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        style={{ color: 'var(--text-secondary)' }}
                        title={inbox.paused ? 'Resume deliveries' : 'Pause deliveries'}
                      >
                        {inbox.paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                        <span>{inbox.paused ? 'Resume' : 'Pause'}</span>
                      </button>

                      {allowed && (
                        <button
                          type="button"
                          disabled={isDemoMode || isBusy}
                          onClick={() =>
                            setConfirmAction((cur) =>
                              cur?.id === inbox.id && cur.type === 'rotate'
                                ? null
                                : { id: inbox.id, type: 'rotate' }
                            )
                          }
                          className="touch-action-btn px-2 py-1 rounded hover:bg-[var(--bg-hover)] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          style={{ color: 'var(--text-secondary)' }}
                          title="Generate a new email address for this feed"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Rotate</span>
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={isDemoMode || isBusy}
                        onClick={() =>
                          setConfirmAction((cur) =>
                            cur?.id === inbox.id && cur.type === 'delete'
                              ? null
                              : { id: inbox.id, type: 'delete' }
                          )
                        }
                        className="touch-action-btn px-2 py-1 rounded hover:bg-[var(--bg-hover)] hover:text-[var(--danger)] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        style={{ color: 'var(--text-muted)' }}
                        title="Delete newsletter address"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </button>
                    </div>
                  </div>

                  {/* Inline confirmation bar for Rotate or Delete */}
                  {pendingConfirm && (
                    <div
                      className="rounded-lg border px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                      style={{
                        backgroundColor:
                          pendingConfirm === 'delete'
                            ? 'rgba(220, 38, 38, 0.06)'
                            : 'var(--accent-subtle)',
                        borderColor:
                          pendingConfirm === 'delete' ? 'var(--danger)' : 'var(--accent)',
                      }}
                    >
                      <span style={{ color: 'var(--text-primary)' }}>
                        {pendingConfirm === 'rotate'
                          ? 'Generate a fresh address? The old address will immediately reject future emails, while all existing issues stay intact.'
                          : `Deactivate ${inbox.address} and remove this feed? Starred and Read Later issues remain saved.`}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setConfirmAction(null)}
                          className="px-2.5 py-1 rounded border text-xs font-medium hover:bg-[var(--bg-hover)] cursor-pointer"
                          style={{ borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            pendingConfirm === 'rotate'
                              ? void handleRotate(inbox)
                              : void handleDelete(inbox)
                          }
                          className="px-2.5 py-1 rounded text-xs font-medium text-white cursor-pointer hover:opacity-90"
                          style={{
                            backgroundColor:
                              pendingConfirm === 'delete' ? 'var(--danger)' : 'var(--accent)',
                          }}
                        >
                          {pendingConfirm === 'rotate' ? 'Rotate address' : 'Delete address'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Compact How It Works guide */}
      <section
        className="rounded-xl border p-5 space-y-2.5"
        style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
      >
        <h4 className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
          How Newsletter-to-RSS works
        </h4>
        <ol className="text-xs space-y-1.5 list-decimal list-inside leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          <li>Create one dedicated address per newsletter (or a shared address for a group of digests).</li>
          <li>Copy the address and enter it in any newsletter signup form or email auto-forwarding filter.</li>
          <li>
            New issues arrive directly in your feed (up to 15 emails/day per feed) with tracking pixels
            removed, ready for Rules, Tags, Smart Streams, offline reading, and Fever API apps.
          </li>
        </ol>
      </section>
    </div>
  );
};
