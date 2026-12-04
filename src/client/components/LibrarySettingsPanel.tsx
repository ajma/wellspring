import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  FileText,
  Folder as FolderIcon,
  Mail,
  Pencil,
  Plus,
  RefreshCw,
  Rss,
  Search,
  Tag as TagIcon,
  Trash2,
  X,
} from 'lucide-react';
import {
  sanitizeFolderIcon,
  type Folder,
  type SidebarSnapshot,
  type Subscription,
  type Tag,
} from '../../shared/types';
import { api } from '../api';
import { FolderEmojiPicker } from './FolderEmojiPicker';

interface LibrarySettingsPanelProps {
  sidebar: SidebarSnapshot;
  onSidebarUpdated: (next: SidebarSnapshot) => void;
  onOpenAddFeed: () => void;
  onToast: (message: string) => void;
}

type SubTab = 'feeds' | 'folders' | 'tags';

const CURATED_TAG_COLORS = [
  '#1A56DB', '#7C3AED', '#DB2777', '#DC2626', '#EA580C',
  '#D97706', '#059669', '#0891B2', '#4F46E5', '#64748B',
];

interface EmojiPopoverState {
  target: { kind: 'new' } | { kind: 'folder'; folderId: string; currentIcon: string | null };
  left: number;
  top: number;
}

interface ColorPopoverState {
  target: { kind: 'new' } | { kind: 'tag'; tagId: string; currentColor: string };
  left: number;
  top: number;
}

function clampPopoverCoords(rect: DOMRect, popW: number, popH: number): { left: number; top: number } {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const actualW = Math.min(popW, vw - 24);
  const actualH = Math.min(popH, vh - 24);
  const left = Math.max(12, Math.min(vw - actualW - 12, Math.round(rect.left)));
  const below = Math.round(rect.bottom + 6);
  const top =
    below + actualH > vh - 12
      ? Math.max(12, Math.min(vh - actualH - 12, Math.round(rect.top - actualH - 6)))
      : below;
  return { left, top };
}

function formatHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export const LibrarySettingsPanel: React.FC<LibrarySettingsPanelProps> = ({
  sidebar,
  onSidebarUpdated,
  onOpenAddFeed,
  onToast,
}) => {
  const [subTab, setSubTab] = useState<SubTab>('feeds');

  // Feeds filter & editing state
  const [feedSearch, setFeedSearch] = useState('');
  const [feedFolderFilter, setFeedFolderFilter] = useState<string>('all');
  const [editingSubId, setEditingSubId] = useState<string | null>(null);
  const [editingSubTitle, setEditingSubTitle] = useState('');
  const [busySubId, setBusySubId] = useState<string | null>(null);
  const [refreshingFeedId, setRefreshingFeedId] = useState<string | null>(null);

  // Folders state
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderIcon, setNewFolderIcon] = useState<string | null>(null);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [editingFolderId, setEditingFolderId] = useState<string | null>(null);
  const [editingFolderName, setEditingFolderName] = useState('');
  const [busyFolderId, setBusyFolderId] = useState<string | null>(null);
  const [emojiPopover, setEmojiPopover] = useState<EmojiPopoverState | null>(null);

  // Tags state
  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState(CURATED_TAG_COLORS[0]);
  const [creatingTag, setCreatingTag] = useState(false);
  const [editingTagId, setEditingTagId] = useState<string | null>(null);
  const [editingTagName, setEditingTagName] = useState('');
  const [busyTagId, setBusyTagId] = useState<string | null>(null);
  const [colorPopover, setColorPopover] = useState<ColorPopoverState | null>(null);
  const colorPopoverRef = useRef<HTMLDivElement | null>(null);

  // Close tag color popover on outside click or Escape
  useEffect(() => {
    if (!colorPopover) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!colorPopoverRef.current?.contains(e.target as Node)) {
        setColorPopover(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setColorPopover(null);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [colorPopover]);

  const sortedFolders = useMemo(
    () => [...sidebar.folders].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })),
    [sidebar.folders]
  );

  const folderFeedCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const sub of sidebar.subscriptions) {
      if (sub.folderId) map.set(sub.folderId, (map.get(sub.folderId) ?? 0) + 1);
    }
    return map;
  }, [sidebar.subscriptions]);

  const filteredSubs = useMemo(() => {
    const q = feedSearch.trim().toLowerCase();
    return [...sidebar.subscriptions]
      .filter((s) => {
        if (feedFolderFilter === 'none' && s.folderId !== null) return false;
        if (feedFolderFilter !== 'all' && feedFolderFilter !== 'none' && s.folderId !== feedFolderFilter) {
          return false;
        }
        if (!q) return true;
        return (
          s.title.toLowerCase().includes(q) ||
          s.url.toLowerCase().includes(q) ||
          (s.siteUrl?.toLowerCase().includes(q) ?? false)
        );
      })
      .sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
  }, [sidebar.subscriptions, feedSearch, feedFolderFilter]);

  const sortedTags = useMemo(
    () => [...sidebar.tags].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })),
    [sidebar.tags]
  );

  // ── Subscription actions ─────────────────────────────────────────
  const saveSubTitle = async (sub: Subscription) => {
    const trimmed = editingSubTitle.trim();
    setEditingSubId(null);
    if (!trimmed || trimmed === sub.title) return;
    setBusySubId(sub.id);
    try {
      const res = await api.updateSubscription(sub.id, { customTitle: trimmed });
      onSidebarUpdated(res.sidebar);
      onToast(`Renamed feed to "${trimmed}"`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to rename feed');
    } finally {
      setBusySubId(null);
    }
  };

  const moveSubFolder = async (sub: Subscription, nextFolderId: string | null) => {
    if (sub.folderId === nextFolderId) return;
    setBusySubId(sub.id);
    try {
      const res = await api.updateSubscription(sub.id, { folderId: nextFolderId });
      onSidebarUpdated(res.sidebar);
      const targetFolder = nextFolderId ? sidebar.folders.find((f) => f.id === nextFolderId) : null;
      onToast(
        targetFolder
          ? `Moved "${sub.title}" to ${targetFolder.name}`
          : `Moved "${sub.title}" to Top level`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to move feed');
    } finally {
      setBusySubId(null);
    }
  };

  const toggleSubAlwaysExtract = async (sub: Subscription) => {
    setBusySubId(sub.id);
    try {
      const res = await api.updateSubscription(sub.id, { alwaysExtract: !sub.alwaysExtract });
      onSidebarUpdated(res.sidebar);
      onToast(
        !sub.alwaysExtract
          ? `Auto full text enabled for ${sub.title}`
          : `Auto full text disabled for ${sub.title}`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update feed');
    } finally {
      setBusySubId(null);
    }
  };

  const refreshSingleFeed = async (sub: Subscription) => {
    setRefreshingFeedId(sub.feedId);
    try {
      const res = await api.refreshFeed(sub.feedId);
      onSidebarUpdated(res.sidebar);
      if (res.result.error) {
        onToast(`${sub.title}: ${res.result.error}`);
      } else if (res.result.skippedFresh) {
        onToast(`${sub.title} was refreshed recently`);
      } else if (res.result.newArticlesCount > 0) {
        onToast(`${sub.title}: ${res.result.newArticlesCount} new articles`);
      } else {
        onToast(`${sub.title} is up to date`);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to refresh feed');
    } finally {
      setRefreshingFeedId(null);
    }
  };

  const unsubscribeFeed = async (sub: Subscription) => {
    if (!confirm(`Unsubscribe from "${sub.title}"?`)) return;
    setBusySubId(sub.id);
    try {
      const res = await api.deleteSubscription(sub.id);
      onSidebarUpdated(res.sidebar);
      onToast(`Unsubscribed from "${sub.title}"`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to unsubscribe');
    } finally {
      setBusySubId(null);
    }
  };

  // ── Folder actions ───────────────────────────────────────────────
  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newFolderName.trim();
    if (!name || creatingFolder) return;
    setCreatingFolder(true);
    try {
      const res = await api.createFolder(name, newFolderIcon);
      onSidebarUpdated(res.sidebar);
      setNewFolderName('');
      setNewFolderIcon(null);
      onToast(`Created folder "${name}"`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to create folder');
    } finally {
      setCreatingFolder(false);
    }
  };

  const saveFolderName = async (folder: Folder) => {
    const trimmed = editingFolderName.trim();
    setEditingFolderId(null);
    if (!trimmed || trimmed === folder.name) return;
    setBusyFolderId(folder.id);
    try {
      const res = await api.updateFolder(folder.id, { name: trimmed });
      onSidebarUpdated(res.sidebar);
      onToast(`Renamed folder to "${trimmed}"`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to rename folder');
    } finally {
      setBusyFolderId(null);
    }
  };

  const applyFolderIcon = async (target: EmojiPopoverState['target'], nextIcon: string | null) => {
    const sanitized = sanitizeFolderIcon(nextIcon);
    setEmojiPopover(null);
    if (target.kind === 'new') {
      setNewFolderIcon(sanitized);
      return;
    }
    setBusyFolderId(target.folderId);
    try {
      const res = await api.updateFolder(target.folderId, { icon: sanitized });
      onSidebarUpdated(res.sidebar);
      onToast(sanitized ? `Updated folder icon to ${sanitized}` : 'Restored default folder icon');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update folder icon');
    } finally {
      setBusyFolderId(null);
    }
  };

  const deleteFolder = async (folder: Folder) => {
    const count = folderFeedCounts.get(folder.id) ?? 0;
    const msg =
      count > 0
        ? `Delete folder "${folder.name}"? Its ${count} ${count === 1 ? 'feed' : 'feeds'} will move to Top level.`
        : `Delete folder "${folder.name}"?`;
    if (!confirm(msg)) return;
    setBusyFolderId(folder.id);
    try {
      const res = await api.deleteFolder(folder.id);
      onSidebarUpdated(res.sidebar);
      onToast(`Deleted folder "${folder.name}"`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to delete folder');
    } finally {
      setBusyFolderId(null);
    }
  };

  const openEmojiPicker = (
    e: React.MouseEvent<HTMLButtonElement>,
    target: EmojiPopoverState['target']
  ) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const { left, top } = clampPopoverCoords(rect, 340, 420);
    setColorPopover(null);
    setEmojiPopover({ target, left, top });
  };

  // ── Tag actions ──────────────────────────────────────────────────
  const handleCreateTag = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newTagName.trim();
    if (!name || creatingTag) return;
    setCreatingTag(true);
    try {
      const res = await api.createTag(name, newTagColor);
      onSidebarUpdated(res.sidebar);
      setNewTagName('');
      onToast(`Created tag "${name}"`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to create tag');
    } finally {
      setCreatingTag(false);
    }
  };

  const saveTagName = async (tag: Tag) => {
    const trimmed = editingTagName.trim();
    setEditingTagId(null);
    if (!trimmed || trimmed === tag.name) return;
    setBusyTagId(tag.id);
    try {
      const res = await api.updateTag(tag.id, { name: trimmed });
      onSidebarUpdated(res.sidebar);
      onToast(`Renamed tag to "${trimmed}"`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to rename tag');
    } finally {
      setBusyTagId(null);
    }
  };

  const applyTagColor = async (target: ColorPopoverState['target'], color: string) => {
    setColorPopover(null);
    if (target.kind === 'new') {
      setNewTagColor(color);
      return;
    }
    setBusyTagId(target.tagId);
    try {
      const res = await api.updateTag(target.tagId, { color });
      onSidebarUpdated(res.sidebar);
      onToast('Updated tag color');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update tag color');
    } finally {
      setBusyTagId(null);
    }
  };

  const deleteTag = async (tag: Tag) => {
    if (!confirm(`Delete tag "${tag.name}"?`)) return;
    setBusyTagId(tag.id);
    try {
      const res = await api.deleteTag(tag.id);
      onSidebarUpdated(res.sidebar);
      onToast(`Deleted tag "${tag.name}"`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to delete tag');
    } finally {
      setBusyTagId(null);
    }
  };

  const openColorPicker = (
    e: React.MouseEvent<HTMLButtonElement>,
    target: ColorPopoverState['target']
  ) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const { left, top } = clampPopoverCoords(rect, 224, 130);
    setColorPopover({ target, left, top });
  };

  return (
    <div className="space-y-5">
      {/* Sub-tabs: Feeds | Folders | Tags */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex p-0.5 rounded-lg border"
          style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
        >
          {(
            [
              { id: 'feeds' as SubTab, label: 'Feeds', count: sidebar.subscriptions.length, Icon: Rss },
              { id: 'folders' as SubTab, label: 'Folders', count: sidebar.folders.length, Icon: FolderIcon },
              { id: 'tags' as SubTab, label: 'Tags', count: sidebar.tags.length, Icon: TagIcon },
            ]
          ).map(({ id, label, count, Icon }) => {
            const active = subTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setSubTab(id)}
                className="touch-action-btn px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                style={{
                  backgroundColor: active ? 'var(--bg-canvas)' : 'transparent',
                  color: active ? 'var(--accent)' : 'var(--text-muted)',
                }}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{label}</span>
                <span
                  className="px-1.5 py-0.5 rounded text-[10px] tabular-nums"
                  style={{
                    backgroundColor: active ? 'var(--accent-subtle)' : 'var(--bg-hover)',
                    color: active ? 'var(--accent)' : 'var(--text-muted)',
                  }}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {subTab === 'feeds' && (
          <button
            type="button"
            onClick={onOpenAddFeed}
            className="touch-action-btn px-3 py-1.5 rounded-lg text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer hover:opacity-90"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add feed</span>
          </button>
        )}
      </div>

      {/* ── FEEDS SUB-TAB ─────────────────────────────────────── */}
      {subTab === 'feeds' && (
        <div
          className="rounded-xl border overflow-hidden"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
        >
          {/* Filter bar */}
          <div
            className="p-3.5 border-b flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
            style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
          >
            <div
              className="flex-1 flex items-center gap-2 px-2.5 h-9 rounded-lg border"
              style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-strong)' }}
            >
              <Search className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
              <input
                type="text"
                value={feedSearch}
                onChange={(e) => setFeedSearch(e.target.value)}
                placeholder="Filter feeds by title or URL…"
                className="flex-1 min-w-0 bg-transparent text-xs outline-none"
                style={{ color: 'var(--text-primary)' }}
              />
              {feedSearch && (
                <button
                  type="button"
                  onClick={() => setFeedSearch('')}
                  className="p-0.5 rounded hover:bg-[var(--bg-hover)] cursor-pointer"
                  style={{ color: 'var(--text-muted)' }}
                  aria-label="Clear filter"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <select
              aria-label="Filter feeds by folder"
              value={feedFolderFilter}
              onChange={(e) => setFeedFolderFilter(e.target.value)}
              className="h-9 px-2.5 rounded-lg border text-xs outline-none cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              <option value="all">All folders ({sidebar.subscriptions.length})</option>
              <option value="none">Top level (no folder)</option>
              {sortedFolders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.icon ? `${f.icon} ${f.name}` : f.name} ({folderFeedCounts.get(f.id) ?? 0})
                </option>
              ))}
            </select>
          </div>

          {filteredSubs.length === 0 ? (
            <div className="p-8 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              {sidebar.subscriptions.length === 0
                ? 'You are not subscribed to any feeds yet.'
                : 'No feeds match your current filter.'}
            </div>
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--border)' }}>
              {filteredSubs.map((sub) => {
                const isEditing = editingSubId === sub.id;
                const isBusy = busySubId === sub.id;
                const isRefreshing = refreshingFeedId === sub.feedId;

                return (
                  <div
                    key={sub.id}
                    className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                    style={{ borderColor: 'var(--border)', opacity: isBusy ? 0.6 : 1 }}
                  >
                    <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
                      {sub.kind === 'newsletter' ? (
                        <Mail
                          className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0"
                          style={{ color: sub.newsletterPaused ? 'var(--text-muted)' : 'var(--accent)' }}
                        />
                      ) : sub.iconUrl ? (
                        <img
                          src={sub.iconUrl}
                          alt=""
                          width={18}
                          height={18}
                          loading="lazy"
                          decoding="async"
                          className="w-[18px] h-[18px] rounded-sm shrink-0 mt-0.5 sm:mt-0 object-cover"
                        />
                      ) : (
                        <Rss
                          className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0 opacity-60"
                          style={{ color: 'var(--text-muted)' }}
                        />
                      )}

                      <div className="min-w-0 flex-1">
                        {isEditing ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              void saveSubTitle(sub);
                            }}
                            className="flex items-center gap-1.5"
                          >
                            <input
                              type="text"
                              autoFocus
                              value={editingSubTitle}
                              onChange={(e) => setEditingSubTitle(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') {
                                  e.stopPropagation();
                                  setEditingSubId(null);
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
                              className="p-1 rounded text-white cursor-pointer"
                              style={{ backgroundColor: 'var(--accent)' }}
                              title="Save name"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingSubId(null)}
                              className="p-1 rounded hover:bg-[var(--bg-hover)] cursor-pointer"
                              style={{ color: 'var(--text-muted)' }}
                              title="Cancel"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </form>
                        ) : (
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-sm font-medium truncate">{sub.title}</span>
                            {sub.unreadCount > 0 && (
                              <span
                                className="px-1.5 py-0.5 rounded text-[10px] font-semibold tabular-nums shrink-0"
                                style={{
                                  backgroundColor: 'var(--accent-subtle)',
                                  color: 'var(--accent)',
                                }}
                              >
                                {sub.unreadCount}
                              </span>
                            )}
                          </div>
                        )}
                        <div className="flex items-center gap-2 text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                          {sub.kind === 'newsletter' ? (
                            <span
                              className="truncate font-mono"
                              title={sub.newsletterAddress || 'Newsletter inbox'}
                            >
                              {sub.newsletterAddress || 'Newsletter inbox'}
                              {sub.newsletterPaused ? ' · Paused' : ''}
                            </span>
                          ) : (
                            <span className="truncate" title={sub.url}>
                              {formatHost(sub.url)}
                            </span>
                          )}
                          {sub.lastError && (
                            <span
                              className="truncate font-medium"
                              style={{ color: 'var(--danger)' }}
                              title={sub.lastError}
                            >
                              · Error: {sub.lastError}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 flex-wrap sm:flex-nowrap">
                      <select
                        aria-label={`Folder for ${sub.title}`}
                        disabled={isBusy}
                        value={sub.folderId || ''}
                        onChange={(e) => void moveSubFolder(sub, e.target.value || null)}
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
                        disabled={isBusy}
                        onClick={() => {
                          setEditingSubId(sub.id);
                          setEditingSubTitle(sub.title);
                        }}
                        title="Rename feed"
                        aria-label={`Rename ${sub.title}`}
                        className="touch-icon-btn p-2 sm:p-1.5 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <Pencil className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                      </button>

                      {sub.kind === 'newsletter' ? (
                        sub.newsletterAddress && (
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard
                                .writeText(sub.newsletterAddress!)
                                .then(() => onToast(`Copied ${sub.newsletterAddress}`))
                                .catch(() => onToast('Could not copy address'));
                            }}
                            title={`Copy ${sub.newsletterAddress}`}
                            aria-label={`Copy newsletter address for ${sub.title}`}
                            className="touch-icon-btn p-2 sm:p-1.5 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            <Copy className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                          </button>
                        )
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void toggleSubAlwaysExtract(sub)}
                            title={
                              sub.alwaysExtract
                                ? 'Auto full text enabled (click to disable)'
                                : 'Enable auto full text for this feed'
                            }
                            aria-label={`Toggle auto full text for ${sub.title}`}
                            className="touch-icon-btn p-2 sm:p-1.5 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer"
                            style={{
                              color: sub.alwaysExtract ? 'var(--accent)' : 'var(--text-muted)',
                              backgroundColor: sub.alwaysExtract ? 'var(--accent-subtle)' : 'transparent',
                            }}
                          >
                            <FileText className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                          </button>

                          <button
                            type="button"
                            disabled={isRefreshing || isBusy}
                            onClick={() => void refreshSingleFeed(sub)}
                            title="Refresh feed"
                            aria-label={`Refresh ${sub.title}`}
                            className="touch-icon-btn p-2 sm:p-1.5 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-50"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            <RefreshCw
                              className={`w-4 h-4 sm:w-3.5 sm:h-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
                            />
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void unsubscribeFeed(sub)}
                        title="Unsubscribe"
                        aria-label={`Unsubscribe from ${sub.title}`}
                        className="touch-icon-btn p-2 sm:p-1.5 rounded-md hover:bg-[var(--bg-hover)] hover:text-[var(--danger)] cursor-pointer"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ── FOLDERS SUB-TAB ───────────────────────────────────── */}
      {subTab === 'folders' && (
        <div
          className="rounded-xl border overflow-hidden"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
        >
          {/* Create folder row with optional emoji picker */}
          <form
            onSubmit={(e) => void handleCreateFolder(e)}
            className="p-3.5 border-b flex items-center gap-2"
            style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
          >
            <button
              type="button"
              onClick={(e) => openEmojiPicker(e, { kind: 'new' })}
              title={
                newFolderIcon
                  ? `Folder icon: ${newFolderIcon} (click to change)`
                  : 'Choose optional emoji (default: folder icon)'
              }
              aria-label="Choose folder icon"
              className="touch-icon-btn w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 hover:bg-[var(--bg-hover)] cursor-pointer transition-colors"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: newFolderIcon ? 'var(--accent)' : 'var(--border-strong)',
                color: 'var(--text-secondary)',
              }}
            >
              {newFolderIcon ? (
                <span className="text-base leading-none">{newFolderIcon}</span>
              ) : (
                <FolderIcon className="w-4 h-4" />
              )}
            </button>

            <input
              type="text"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="New folder name…"
              className="flex-1 min-w-0 h-9 px-3 rounded-lg border text-xs outline-none"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            />

            <button
              type="submit"
              disabled={!newFolderName.trim() || creatingFolder}
              className="touch-action-btn h-9 px-3.5 rounded-lg text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create</span>
            </button>
          </form>

          {sortedFolders.length === 0 ? (
            <div className="p-8 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              No folders yet. Create a folder above to group your feeds, and optionally assign an emoji icon.
            </div>
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--border)' }}>
              {sortedFolders.map((folder) => {
                const isEditing = editingFolderId === folder.id;
                const isBusy = busyFolderId === folder.id;
                const feedCount = folderFeedCounts.get(folder.id) ?? 0;

                return (
                  <div
                    key={folder.id}
                    className="px-4 py-3 flex items-center justify-between gap-3"
                    style={{ borderColor: 'var(--border)', opacity: isBusy ? 0.6 : 1 }}
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={(e) =>
                          openEmojiPicker(e, {
                            kind: 'folder',
                            folderId: folder.id,
                            currentIcon: folder.icon,
                          })
                        }
                        title={
                          folder.icon
                            ? `Emoji: ${folder.icon} — click to change or reset to default folder icon`
                            : 'Default folder icon — click to assign an emoji'
                        }
                        aria-label={`Change icon for folder ${folder.name}`}
                        className="touch-icon-btn w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 hover:bg-[var(--bg-hover)] hover:border-[var(--accent)] cursor-pointer transition-colors"
                        style={{
                          backgroundColor: 'var(--bg-canvas)',
                          borderColor: folder.icon ? 'var(--accent)' : 'var(--border-strong)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {folder.icon ? (
                          <span className="text-base leading-none">{folder.icon}</span>
                        ) : (
                          <FolderIcon className="w-4 h-4" />
                        )}
                      </button>

                      <div className="min-w-0 flex-1">
                        {isEditing ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              void saveFolderName(folder);
                            }}
                            className="flex items-center gap-1.5"
                          >
                            <input
                              type="text"
                              autoFocus
                              value={editingFolderName}
                              onChange={(e) => setEditingFolderName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') {
                                  e.stopPropagation();
                                  setEditingFolderId(null);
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
                              className="p-1 rounded text-white cursor-pointer"
                              style={{ backgroundColor: 'var(--accent)' }}
                              title="Save folder name"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingFolderId(null)}
                              className="p-1 rounded hover:bg-[var(--bg-hover)] cursor-pointer"
                              style={{ color: 'var(--text-muted)' }}
                              title="Cancel"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </form>
                        ) : (
                          <div className="text-sm font-medium truncate">{folder.name}</div>
                        )}
                        <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                          {feedCount} {feedCount === 1 ? 'feed' : 'feeds'}
                          {folder.unreadCount > 0 && ` · ${folder.unreadCount} unread`}
                          {folder.icon ? ' · Custom emoji' : ' · Default folder icon'}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setEditingFolderId(folder.id);
                          setEditingFolderName(folder.name);
                        }}
                        title="Rename folder"
                        aria-label={`Rename ${folder.name}`}
                        className="touch-icon-btn p-2 sm:p-1.5 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <Pencil className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void deleteFolder(folder)}
                        title="Delete folder"
                        aria-label={`Delete ${folder.name}`}
                        className="touch-icon-btn p-2 sm:p-1.5 rounded-md hover:bg-[var(--bg-hover)] hover:text-[var(--danger)] cursor-pointer"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ── TAGS SUB-TAB ──────────────────────────────────────── */}
      {subTab === 'tags' && (
        <div
          className="rounded-xl border overflow-hidden"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
        >
          {/* Create tag row */}
          <form
            onSubmit={(e) => void handleCreateTag(e)}
            className="p-3.5 border-b flex items-center gap-2"
            style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
          >
            <button
              type="button"
              onClick={(e) => openColorPicker(e, { kind: 'new' })}
              title="Choose tag color"
              aria-label="Choose new tag color"
              className="touch-icon-btn w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 hover:bg-[var(--bg-hover)] cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-strong)',
              }}
            >
              <span className="w-4 h-4 rounded-full" style={{ backgroundColor: newTagColor }} />
            </button>

            <input
              type="text"
              value={newTagName}
              onChange={(e) => setNewTagName(e.target.value)}
              placeholder="New tag name…"
              className="flex-1 min-w-0 h-9 px-3 rounded-lg border text-xs outline-none"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            />

            <button
              type="submit"
              disabled={!newTagName.trim() || creatingTag}
              className="touch-action-btn h-9 px-3.5 rounded-lg text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create</span>
            </button>
          </form>

          {sortedTags.length === 0 ? (
            <div className="p-8 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              No tags yet. Create tags above to label articles manually or via Rules.
            </div>
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--border)' }}>
              {sortedTags.map((tag) => {
                const isEditing = editingTagId === tag.id;
                const isBusy = busyTagId === tag.id;

                return (
                  <div
                    key={tag.id}
                    className="px-4 py-3 flex items-center justify-between gap-3"
                    style={{ borderColor: 'var(--border)', opacity: isBusy ? 0.6 : 1 }}
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={(e) =>
                          openColorPicker(e, {
                            kind: 'tag',
                            tagId: tag.id,
                            currentColor: tag.color,
                          })
                        }
                        title="Change tag color"
                        aria-label={`Change color for tag ${tag.name}`}
                        className="touch-icon-btn w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 hover:bg-[var(--bg-hover)] cursor-pointer"
                        style={{
                          backgroundColor: 'var(--bg-canvas)',
                          borderColor: 'var(--border-strong)',
                        }}
                      >
                        <TagIcon className="w-4 h-4" style={{ color: tag.color }} />
                      </button>

                      <div className="min-w-0 flex-1">
                        {isEditing ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              void saveTagName(tag);
                            }}
                            className="flex items-center gap-1.5"
                          >
                            <input
                              type="text"
                              autoFocus
                              value={editingTagName}
                              onChange={(e) => setEditingTagName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') {
                                  e.stopPropagation();
                                  setEditingTagId(null);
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
                              className="p-1 rounded text-white cursor-pointer"
                              style={{ backgroundColor: 'var(--accent)' }}
                              title="Save tag name"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingTagId(null)}
                              className="p-1 rounded hover:bg-[var(--bg-hover)] cursor-pointer"
                              style={{ color: 'var(--text-muted)' }}
                              title="Cancel"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </form>
                        ) : (
                          <div className="text-sm font-medium truncate">{tag.name}</div>
                        )}
                        <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                          {tag.articleCount} {tag.articleCount === 1 ? 'article' : 'articles'}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setEditingTagId(tag.id);
                          setEditingTagName(tag.name);
                        }}
                        title="Rename tag"
                        aria-label={`Rename ${tag.name}`}
                        className="touch-icon-btn p-2 sm:p-1.5 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <Pencil className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void deleteTag(tag)}
                        title="Delete tag"
                        aria-label={`Delete ${tag.name}`}
                        className="touch-icon-btn p-2 sm:p-1.5 rounded-md hover:bg-[var(--bg-hover)] hover:text-[var(--danger)] cursor-pointer"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Fixed-position Full Unicode Folder Emoji Picker Popover */}
      {emojiPopover && (
        <FolderEmojiPicker
          left={emojiPopover.left}
          top={emojiPopover.top}
          currentIcon={
            emojiPopover.target.kind === 'folder'
              ? emojiPopover.target.currentIcon
              : newFolderIcon
          }
          onSelect={(emoji) => void applyFolderIcon(emojiPopover.target, emoji)}
          onClose={() => setEmojiPopover(null)}
        />
      )}

      {/* Fixed-position Tag Color Picker Popover */}
      {colorPopover && (
        <div
          ref={colorPopoverRef}
          data-ui-group="overlay"
          className="fixed z-50 w-[224px] rounded-xl border p-3 space-y-2.5 shadow-xl modal-panel-enter"
          style={{
            left: colorPopover.left,
            top: colorPopover.top,
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
          }}
        >
          <div className="text-xs font-semibold">Tag color</div>
          <div className="grid grid-cols-5 gap-2">
            {CURATED_TAG_COLORS.map((color) => (
              <button
                key={color}
                type="button"
                onClick={() => void applyTagColor(colorPopover.target, color)}
                className="w-7 h-7 rounded-full cursor-pointer transition-transform hover:scale-110 border border-white/20"
                style={{ backgroundColor: color }}
                aria-label={`Set tag color ${color}`}
              />
            ))}
          </div>
          <label className="flex items-center justify-between pt-2 border-t text-xs cursor-pointer" style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}>
            <span>Custom color</span>
            <input
              type="color"
              value={
                colorPopover.target.kind === 'tag'
                  ? colorPopover.target.currentColor
                  : newTagColor
              }
              onChange={(e) => void applyTagColor(colorPopover.target, e.target.value)}
              className="w-6 h-6 rounded cursor-pointer bg-transparent border-0"
            />
          </label>
        </div>
      )}
    </div>
  );
};
