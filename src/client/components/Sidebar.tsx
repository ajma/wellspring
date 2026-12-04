import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Rss,
  LayoutDashboard,
  Inbox,
  Mail,
  Star,
  Bookmark,
  Folder as FolderIcon,
  FolderOpen,
  ChevronRight,
  Plus,
  Tag as TagIcon,
  Sliders,
  Settings,
  LogOut,
  Trash2,
  FolderPlus,
  Search,
  Shield,
  X,
  ArrowDownAZ,
  ArrowDownWideNarrow,
  Check,
  CheckCheck,
  Eye,
  SwatchBook,
} from 'lucide-react';
import type {
  FilterMode,
  Folder,
  SidebarSnapshot,
  SidebarSortMode,
  StreamTarget,
  Subscription,
  User,
} from '../../shared/types';

export interface SidebarNavItem {
  key: string;
  target: StreamTarget;
  label: string;
  isFolder?: boolean;
  folderId?: string;
}

export function sortSidebarFolders(folders: Folder[], sortMode: SidebarSortMode): Folder[] {
  return [...folders].sort((a, b) => {
    if (sortMode === 'unread' && b.unreadCount !== a.unreadCount) {
      return b.unreadCount - a.unreadCount;
    }
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });
}

export function sortSidebarSubscriptions(subs: Subscription[], sortMode: SidebarSortMode): Subscription[] {
  return [...subs].sort((a, b) => {
    if (sortMode === 'unread' && b.unreadCount !== a.unreadCount) {
      return b.unreadCount - a.unreadCount;
    }
    return a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });
  });
}

export function buildSidebarNavItems(
  sidebar: SidebarSnapshot,
  sidebarFilterMode: FilterMode = 'all',
  activeStream?: StreamTarget,
  sidebarSortMode: SidebarSortMode = 'alpha'
): SidebarNavItem[] {
  const items: SidebarNavItem[] = [
    { key: 'dashboard', target: { type: 'dashboard' }, label: 'Dashboard' },
    { key: 'all', target: { type: 'all' }, label: 'All Articles' },
    { key: 'starred', target: { type: 'starred' }, label: 'Starred' },
    { key: 'read_later', target: { type: 'read_later' }, label: 'Read Later' },
  ];

  const onlyUnread = sidebarFilterMode === 'unread';
  const activeFeedId = activeStream?.type === 'feed' ? activeStream.id : null;
  const activeFolderId = activeStream?.type === 'folder' ? activeStream.id : null;

  for (const folder of sortSidebarFolders(sidebar.folders, sidebarSortMode)) {
    const folderSubs = sortSidebarSubscriptions(
      sidebar.subscriptions.filter(
        (s) =>
          s.folderId === folder.id &&
          (!onlyUnread || s.unreadCount > 0 || s.feedId === activeFeedId)
      ),
      sidebarSortMode
    );
    if (
      onlyUnread &&
      folder.unreadCount === 0 &&
      folder.id !== activeFolderId &&
      folderSubs.length === 0
    ) {
      continue;
    }

    items.push({
      key: `folder:${folder.id}`,
      target: { type: 'folder', id: folder.id },
      label: folder.name,
      isFolder: true,
      folderId: folder.id,
    });
    if (!folder.collapsed) {
      for (const sub of folderSubs) {
        items.push({
          key: `feed:${sub.feedId}`,
          target: { type: 'feed', id: sub.feedId },
          label: sub.title,
        });
      }
    }
  }

  const ungrouped = sortSidebarSubscriptions(
    sidebar.subscriptions.filter(
      (s) => !s.folderId && (!onlyUnread || s.unreadCount > 0 || s.feedId === activeFeedId)
    ),
    sidebarSortMode
  );
  for (const sub of ungrouped) {
    items.push({
      key: `feed:${sub.feedId}`,
      target: { type: 'feed', id: sub.feedId },
      label: sub.title,
    });
  }

  for (const ss of sidebar.savedSearches) {
    items.push({
      key: `saved_search:${ss.id}`,
      target: { type: 'saved_search', id: ss.id },
      label: ss.name,
    });
  }

  for (const tag of sidebar.tags) {
    items.push({
      key: `tag:${tag.id}`,
      target: { type: 'tag', id: tag.id },
      label: tag.name,
    });
  }

  return items;
}

export function streamKey(target: StreamTarget): string {
  return 'id' in target ? `${target.type}:${target.id}` : target.type;
}

type DragItem =
  | { kind: 'folder'; id: string }
  | { kind: 'feed'; id: string };

type DropIndicator =
  | { kind: 'folder-before'; folderId: string }
  | { kind: 'folder-after'; folderId: string }
  | { kind: 'folder-into'; folderId: string }
  | { kind: 'feed-before'; subId: string; folderId: string | null }
  | { kind: 'feed-after'; subId: string; folderId: string | null }
  | { kind: 'root-end' };

const DropLine: React.FC = () => (
  <div className="relative h-0.5 my-0.5 rounded-full pointer-events-none" style={{ backgroundColor: 'var(--accent)' }}>
    <span
      className="absolute -left-1 top-1/2 -translate-y-1/2 w-2 h-2 rounded-full"
      style={{ backgroundColor: 'var(--accent)' }}
    />
  </div>
);

const UnreadMarkReadBadge: React.FC<{
  count: number;
  label: string;
  compact?: boolean;
  pill?: boolean;
  active?: boolean;
  onMarkRead: () => void;
}> = ({ count, label, compact = false, pill = false, active = false, onMarkRead }) => {
  if (count <= 0) return null;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onMarkRead();
      }}
      title={`Mark all ${count.toLocaleString()} unread in ${label} as read`}
      aria-label={`Mark all ${count.toLocaleString()} unread in ${label} as read`}
      className={`group/unread relative inline-flex items-center justify-center shrink-0 h-5 leading-none rounded cursor-pointer transition-colors ${
        pill
          ? 'min-w-[26px] px-1.5 text-[11px] font-semibold tabular-nums hover:opacity-90'
          : `min-w-[24px] px-1 ${compact ? 'text-[11px]' : 'text-xs'} font-semibold tabular-nums hover:bg-[var(--bg-hover)]`
      }`}
      style={
        pill
          ? { backgroundColor: 'var(--shell-notif-bg)', color: 'var(--shell-notif-text)' }
          : active
            ? { color: 'var(--shell-sidebar-selected-text)', opacity: 0.9 }
            : { color: 'var(--text-muted)' }
      }
    >
      <span className="group-hover/unread:opacity-0 group-focus-visible/unread:opacity-0">
        {count}
      </span>
      <CheckCheck className="pointer-events-none absolute inset-0 m-auto w-3.5 h-3.5 opacity-0 group-hover/unread:opacity-100 group-focus-visible/unread:opacity-100" />
    </button>
  );
};

interface SidebarProps {
  user: User;
  sidebar: SidebarSnapshot;
  activeStream: StreamTarget;
  highlightedSidebarKey: string | null;
  sidebarFilterMode: FilterMode;
  onChangeSidebarFilterMode: (mode: FilterMode) => void;
  sidebarSortMode: SidebarSortMode;
  onChangeSidebarSortMode: (mode: SidebarSortMode) => void;
  onMarkStreamRead: (target: StreamTarget, label: string) => void;
  onSelectStream: (target: StreamTarget) => void;
  onToggleFolderCollapse: (folderId: string, collapsed: boolean) => void;
  onCreateFolder: (name: string) => Promise<void>;
  onReorderFolders: (folderIds: string[]) => Promise<void>;
  onReorderSubscriptions: (
    items: Array<{ id: string; folderId: string | null; sortOrder: number }>,
    expandFolderId?: string | null,
    toastMessage?: string
  ) => Promise<void>;
  onDeleteTag: (tagId: string) => Promise<void>;
  onCreateSavedSearch: (name: string, query: string) => Promise<void>;
  onDeleteSavedSearch: (id: string) => Promise<void>;
  onOpenAddFeed: () => void;
  onOpenRules: () => void;
  onOpenPreferences: () => void;
  onOpenFeedSettings?: () => void;
  onOpenPricing: () => void;
  onOpenAdmin: () => void;
  onOpenDesignSystem?: () => void;
  onLogout: () => void;
  isMobileDrawer?: boolean;
  onCloseMobileDrawer?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  user,
  sidebar,
  activeStream,
  highlightedSidebarKey,
  sidebarFilterMode,
  onChangeSidebarFilterMode,
  sidebarSortMode,
  onChangeSidebarSortMode,
  onMarkStreamRead,
  onSelectStream,
  onToggleFolderCollapse,
  onCreateFolder,
  onReorderFolders,
  onReorderSubscriptions,
  onDeleteTag,
  onCreateSavedSearch,
  onDeleteSavedSearch,
  onOpenAddFeed,
  onOpenRules,
  onOpenPreferences,
  onOpenFeedSettings,
  onOpenPricing,
  onOpenAdmin,
  onOpenDesignSystem,
  onLogout,
  isMobileDrawer = false,
  onCloseMobileDrawer,
}) => {
  const [addingFolder, setAddingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [addingSearch, setAddingSearch] = useState(false);
  const [newSearchName, setNewSearchName] = useState('');
  const [newSearchQuery, setNewSearchQuery] = useState('');
  const [dragItem, setDragItem] = useState<DragItem | null>(null);
  const [feedViewMenuPos, setFeedViewMenuPos] = useState<{ left: number; top: number } | null>(null);
  const feedViewBtnRef = useRef<HTMLButtonElement | null>(null);
  const feedViewMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!feedViewMenuPos) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        feedViewMenuRef.current?.contains(target) ||
        feedViewBtnRef.current?.contains(target)
      ) {
        return;
      }
      setFeedViewMenuPos(null);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setFeedViewMenuPos(null);
      }
    };
    const handleResize = () => setFeedViewMenuPos(null);
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', handleResize);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', handleResize);
    };
  }, [feedViewMenuPos]);

  const toggleFeedViewMenu = () => {
    if (feedViewMenuPos) {
      setFeedViewMenuPos(null);
      return;
    }
    const rect = feedViewBtnRef.current?.getBoundingClientRect();
    if (!rect) return;
    const popW = 220;
    const popH = 186;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const minLeft = isMobileDrawer ? 12 : 76;
    const left = Math.max(minLeft, Math.min(vw - popW - 12, Math.round(rect.right - popW)));
    const below = Math.round(rect.bottom + 6);
    const top = below + popH > vh - 12 ? Math.max(12, Math.round(rect.top - popH - 6)) : below;
    setFeedViewMenuPos({ left, top });
  };
  const [dropIndicator, setDropIndicator] = useState<DropIndicator | null>(null);
  const hoverExpandTimerRef = useRef<number | null>(null);
  const activeKey = streamKey(activeStream);

  const clearHoverExpand = () => {
    if (hoverExpandTimerRef.current !== null) {
      window.clearTimeout(hoverExpandTimerRef.current);
      hoverExpandTimerRef.current = null;
    }
  };

  const resetDrag = () => {
    clearHoverExpand();
    setDragItem(null);
    setDropIndicator(null);
  };

  const handleFolderDragStart = (e: React.DragEvent, folderId: string) => {
    e.stopPropagation();
    e.dataTransfer.setData('application/x-wellspring-drag', JSON.stringify({ kind: 'folder', id: folderId }));
    e.dataTransfer.setData('text/plain', folderId);
    e.dataTransfer.effectAllowed = 'move';
    setDragItem({ kind: 'folder', id: folderId });
  };

  const handleFeedDragStart = (e: React.DragEvent, subId: string) => {
    e.stopPropagation();
    e.dataTransfer.setData('application/x-wellspring-drag', JSON.stringify({ kind: 'feed', id: subId }));
    e.dataTransfer.setData('text/plain', subId);
    e.dataTransfer.effectAllowed = 'move';
    setDragItem({ kind: 'feed', id: subId });
  };

  const readDragItem = (e: React.DragEvent): DragItem | null => {
    if (dragItem) return dragItem;
    try {
      const raw = e.dataTransfer.getData('application/x-wellspring-drag');
      if (raw) return JSON.parse(raw) as DragItem;
    } catch {
      // ignore
    }
    return null;
  };

  // Compute before/after based on pointer Y relative to element midpoint
  const getEdge = (e: React.DragEvent): 'before' | 'after' => {
    const rect = e.currentTarget.getBoundingClientRect();
    return e.clientY - rect.top < rect.height / 2 ? 'before' : 'after';
  };

  // Commit a feed reorder / move into targetFolderId at insertion index
  const commitFeedDrop = (
    draggedSubId: string,
    targetFolderId: string | null,
    targetSubId: string | null,
    position: 'before' | 'after' | 'end'
  ) => {
    const dragged = sidebar.subscriptions.find((s) => s.id === draggedSubId);
    if (!dragged) return;
    if (targetSubId === draggedSubId) return;

    const prevFolderId = dragged.folderId;
    const destSubs = sidebar.subscriptions.filter(
      (s) => s.folderId === targetFolderId && s.id !== draggedSubId
    );

    let insertIdx = destSubs.length;
    if (targetSubId && position !== 'end') {
      const idx = destSubs.findIndex((s) => s.id === targetSubId);
      if (idx !== -1) {
        insertIdx = position === 'before' ? idx : idx + 1;
      }
    }

    const updatedDest = [...destSubs];
    updatedDest.splice(insertIdx, 0, { ...dragged, folderId: targetFolderId });

    const updates: Array<{ id: string; folderId: string | null; sortOrder: number }> = updatedDest.map(
      (s, i) => ({ id: s.id, folderId: targetFolderId, sortOrder: i })
    );

    // Also normalize sortOrder in the source folder if moving across folders
    if (prevFolderId !== targetFolderId) {
      const sourceRemaining = sidebar.subscriptions.filter(
        (s) => s.folderId === prevFolderId && s.id !== draggedSubId
      );
      sourceRemaining.forEach((s, i) => {
        updates.push({ id: s.id, folderId: prevFolderId, sortOrder: i });
      });
    }

    // Skip no-op if order and folder are identical
    if (prevFolderId === targetFolderId) {
      const prevIds = sidebar.subscriptions
        .filter((s) => s.folderId === targetFolderId)
        .map((s) => s.id);
      const nextIds = updatedDest.map((s) => s.id);
      if (prevIds.length === nextIds.length && prevIds.every((id, i) => id === nextIds[i])) {
        return;
      }
    }

    const targetFolder = targetFolderId
      ? sidebar.folders.find((f) => f.id === targetFolderId)
      : null;
    const toastMsg =
      prevFolderId !== targetFolderId
        ? targetFolder
          ? `Moved "${dragged.title}" to ${targetFolder.name}`
          : `Moved "${dragged.title}" to top level`
        : undefined;

    void onReorderSubscriptions(
      updates,
      prevFolderId !== targetFolderId ? targetFolderId : null,
      toastMsg
    );
  };

  // Commit a folder reorder before/after targetFolderId
  const commitFolderDrop = (
    draggedFolderId: string,
    targetFolderId: string,
    position: 'before' | 'after'
  ) => {
    if (draggedFolderId === targetFolderId) return;
    const remaining = sidebar.folders.filter((f) => f.id !== draggedFolderId);
    const targetIdx = remaining.findIndex((f) => f.id === targetFolderId);
    if (targetIdx === -1) return;
    const insertIdx = position === 'before' ? targetIdx : targetIdx + 1;
    const nextOrder = [...remaining.map((f) => f.id)];
    nextOrder.splice(insertIdx, 0, draggedFolderId);

    const prevOrder = sidebar.folders.map((f) => f.id);
    if (prevOrder.every((id, i) => id === nextOrder[i])) return;

    void onReorderFolders(nextOrder);
  };

  const handleFolderHeaderDragOver = (
    e: React.DragEvent,
    folderId: string,
    isCollapsed: boolean
  ) => {
    const active = readDragItem(e);
    if (!active) return;

    if (active.kind === 'folder') {
      if (active.id === folderId) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'move';
      const edge = getEdge(e);
      setDropIndicator(
        edge === 'before'
          ? { kind: 'folder-before', folderId }
          : { kind: 'folder-after', folderId }
      );
      return;
    }

    // Dragging a feed onto a folder header -> drop into folder
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    if (dropIndicator?.kind !== 'folder-into' || dropIndicator.folderId !== folderId) {
      setDropIndicator({ kind: 'folder-into', folderId });
      clearHoverExpand();
      if (isCollapsed) {
        hoverExpandTimerRef.current = window.setTimeout(() => {
          onToggleFolderCollapse(folderId, false);
        }, 450);
      }
    }
  };

  const handleFolderHeaderDrop = (e: React.DragEvent, folderId: string) => {
    e.preventDefault();
    e.stopPropagation();
    const active = readDragItem(e);
    const currentIndicator = dropIndicator;
    resetDrag();
    if (!active) return;

    if (active.kind === 'folder') {
      const pos =
        currentIndicator?.kind === 'folder-before' || currentIndicator?.kind === 'folder-after'
          ? currentIndicator.kind === 'folder-before'
            ? 'before'
            : 'after'
          : getEdge(e);
      commitFolderDrop(active.id, folderId, pos);
    } else if (active.kind === 'feed') {
      commitFeedDrop(active.id, folderId, null, 'end');
    }
  };

  const handleFeedDragOver = (
    e: React.DragEvent,
    targetSub: Subscription
  ) => {
    const active = readDragItem(e);
    if (!active || active.kind !== 'feed') return;
    if (active.id === targetSub.id) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    clearHoverExpand();
    const edge = getEdge(e);
    setDropIndicator(
      edge === 'before'
        ? { kind: 'feed-before', subId: targetSub.id, folderId: targetSub.folderId }
        : { kind: 'feed-after', subId: targetSub.id, folderId: targetSub.folderId }
    );
  };

  const handleFeedDrop = (e: React.DragEvent, targetSub: Subscription) => {
    e.preventDefault();
    e.stopPropagation();
    const active = readDragItem(e);
    const currentIndicator = dropIndicator;
    resetDrag();
    if (!active || active.kind !== 'feed') return;
    const pos =
      currentIndicator?.kind === 'feed-before' || currentIndicator?.kind === 'feed-after'
        ? currentIndicator.kind === 'feed-before'
          ? 'before'
          : 'after'
        : getEdge(e);
    commitFeedDrop(active.id, targetSub.folderId, targetSub.id, pos);
  };

  const draggingFeed =
    dragItem?.kind === 'feed'
      ? sidebar.subscriptions.find((s) => s.id === dragItem.id) ?? null
      : null;

  const handleFolderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    await onCreateFolder(newFolderName.trim());
    setNewFolderName('');
    setAddingFolder(false);
  };

  const rowStyle = (key: string): React.CSSProperties => {
    const isActive = key === activeKey;
    const isHighlighted = key === highlightedSidebarKey;
    return {
      backgroundColor: isActive ? 'var(--bg-selected)' : 'transparent',
      color: isActive ? 'var(--shell-sidebar-selected-text)' : 'var(--text-primary)',
      outline: isHighlighted ? '2px solid var(--accent)' : 'none',
      outlineOffset: '-2px',
    };
  };

  const onlyUnread = sidebarFilterMode === 'unread' && !dragItem;
  const activeFeedId = activeStream.type === 'feed' ? activeStream.id : null;
  const activeFolderId = activeStream.type === 'folder' ? activeStream.id : null;

  const filteredFolders = sidebar.folders.filter((folder) => {
    if (!onlyUnread) return true;
    if (folder.unreadCount > 0 || folder.id === activeFolderId) return true;
    return sidebar.subscriptions.some(
      (s) => s.folderId === folder.id && s.feedId === activeFeedId
    );
  });
  const visibleFolders = dragItem
    ? filteredFolders
    : sortSidebarFolders(filteredFolders, sidebarSortMode);

  const filteredUngroupedSubs = sidebar.subscriptions.filter(
    (s) => !s.folderId && (!onlyUnread || s.unreadCount > 0 || s.feedId === activeFeedId)
  );
  const ungroupedSubs = dragItem
    ? filteredUngroupedSubs
    : sortSidebarSubscriptions(filteredUngroupedSubs, sidebarSortMode);

  const renderFeedRow = (sub: Subscription, compact: boolean) => {
    const sKey = `feed:${sub.feedId}`;
    const isDragging = dragItem?.kind === 'feed' && dragItem.id === sub.id;
    const showLineBefore =
      dropIndicator?.kind === 'feed-before' && dropIndicator.subId === sub.id;
    const showLineAfter =
      dropIndicator?.kind === 'feed-after' && dropIndicator.subId === sub.id;

    return (
      <div
        key={sub.id}
        onDragOver={(e) => handleFeedDragOver(e, sub)}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            if (
              (dropIndicator?.kind === 'feed-before' || dropIndicator?.kind === 'feed-after') &&
              dropIndicator.subId === sub.id
            ) {
              setDropIndicator(null);
            }
          }
        }}
        onDrop={(e) => handleFeedDrop(e, sub)}
      >
        {showLineBefore && <DropLine />}
        <div
          draggable
          onDragStart={(e) => handleFeedDragStart(e, sub.id)}
          onDragEnd={resetDrag}
          style={{
            ...rowStyle(sKey),
            opacity: isDragging ? 0.4 : 1,
          }}
          className={`touch-row group w-full ${
            compact
              ? 'px-1.5 py-2 md:py-1 text-[13.5px] md:text-[12.5px]'
              : 'px-2.5 py-2 md:py-1.5 text-[13.5px] md:text-[13px]'
          } rounded-md flex items-center justify-between gap-1 transition-colors duration-150 hover:bg-[var(--bg-hover)] cursor-grab active:cursor-grabbing`}
        >
          <button
            type="button"
            onClick={() => onSelectStream({ type: 'feed', id: sub.feedId })}
            className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
          >
            {sub.kind === 'newsletter' ? (
              <Mail
                className="w-4 h-4 shrink-0"
                style={{ opacity: sub.newsletterPaused ? 0.35 : 0.7 }}
              />
            ) : sub.iconUrl ? (
              <img
                src={sub.iconUrl}
                alt=""
                width={16}
                height={16}
                loading="lazy"
                decoding="async"
                draggable={false}
                className="w-4 h-4 rounded-sm shrink-0 object-cover"
                onError={(e) => {
                  (e.target as HTMLImageElement).style.display = 'none';
                }}
              />
            ) : (
              <Rss className="w-4 h-4 shrink-0 opacity-60" />
            )}
            <span className={`truncate ${sub.unreadCount > 0 ? 'font-medium' : ''}`}>
              {sub.title}
            </span>
          </button>
          <UnreadMarkReadBadge
            count={sub.unreadCount}
            label={sub.title}
            compact={compact}
            active={sKey === activeKey}
            onMarkRead={() => onMarkStreamRead({ type: 'feed', id: sub.feedId }, sub.title)}
          />
        </div>
        {showLineAfter && <DropLine />}
      </div>
    );
  };

  return (
    <aside
      data-ui-region={isMobileDrawer ? 'Mobile Drawer' : 'Sidebar'}
      data-ui-group="shell"
      className={`shell-sidebar ${
        isMobileDrawer ? 'w-[285px] max-w-[85vw] shadow-2xl drawer-slide-enter' : 'w-64'
      } shrink-0 h-full flex flex-col border-r select-none`}
      style={
        isMobileDrawer
          ? {
              backgroundColor: 'var(--shell-frame-bg)',
              backgroundImage:
                'linear-gradient(var(--shell-sidebar-overlay-bg), var(--shell-sidebar-overlay-bg)), var(--shell-frame-bg-image)',
              borderColor: 'var(--border)',
            }
          : { backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }
      }
    >
      {/* Header (aligned with main pane TopBar height) */}
      <div
        data-ui-region="Sidebar Header"
        data-ui-group="sidebar"
        className="h-12 px-3.5 flex items-center justify-between gap-2 border-b shrink-0"
        style={{ borderColor: 'var(--border)' }}
      >
        <button
          type="button"
          onClick={() => onSelectStream({ type: 'dashboard' })}
          className="flex items-center gap-2 min-w-0 cursor-pointer"
        >
          {isMobileDrawer && (
            <div
              className="w-6 h-6 rounded flex items-center justify-center text-white shrink-0"
              style={{ backgroundColor: '#2563eb' }}
            >
              <Rss className="w-3.5 h-3.5" />
            </div>
          )}
          <span className="font-semibold text-[15px] tracking-tight truncate">Wellspring</span>
          {!isMobileDrawer && user.plan !== 'free' && (
            <span
              className="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide shrink-0"
              style={{
                backgroundColor: 'var(--accent-subtle)',
                color: 'var(--accent)',
              }}
            >
              {user.plan}
            </span>
          )}
        </button>

        {isMobileDrawer && onCloseMobileDrawer ? (
          <button
            type="button"
            onClick={onCloseMobileDrawer}
            title="Close menu"
            className="touch-icon-btn p-2 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
          >
            <X className="w-5 h-5" />
          </button>
        ) : (
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={onOpenAddFeed}
              title="Add feed or import OPML (a)"
              aria-label="Add feed"
              className="p-1.5 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer transition-colors"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Plus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setAddingFolder((v) => !v)}
              title="New folder"
              aria-label="New folder"
              className="p-1.5 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer transition-colors"
              style={{ color: 'var(--text-secondary)' }}
            >
              <FolderPlus className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* Scrollable tree */}
      <nav className="flex-1 overflow-y-auto px-2 py-2.5 space-y-4">
        {/* Core sections: full set on mobile drawer; streamlined All Articles on desktop (Home/Starred/Later live in NavRail) */}
        <div className="space-y-0.5">
          {isMobileDrawer && (
            <button
              type="button"
              onClick={() => onSelectStream({ type: 'dashboard' })}
              style={rowStyle('dashboard')}
              className="touch-row w-full px-2.5 py-2 rounded-md flex items-center justify-between text-[13.5px] font-medium hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <LayoutDashboard className="w-[18px] h-[18px] opacity-75" />
                Dashboard
              </span>
            </button>
          )}

          <div
            style={rowStyle('all')}
            className="touch-row w-full px-2.5 py-2 md:py-1.5 rounded-md flex items-center justify-between gap-1 text-[13.5px] md:text-[13px] font-medium hover:bg-[var(--bg-hover)]"
          >
            <button
              type="button"
              onClick={() => onSelectStream({ type: 'all' })}
              className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
            >
              <Inbox className="w-[18px] h-[18px] md:w-4 md:h-4 opacity-80 shrink-0" />
              <span className="truncate">All Articles</span>
            </button>
            <UnreadMarkReadBadge
              count={sidebar.counts.allUnread}
              label="All Articles"
              active={activeKey === 'all'}
              onMarkRead={() => onMarkStreamRead({ type: 'all' }, 'All Articles')}
            />
          </div>

          {isMobileDrawer && (
            <>
              <button
                type="button"
                onClick={() => onSelectStream({ type: 'starred' })}
                style={rowStyle('starred')}
                className="touch-row w-full px-2.5 py-2 rounded-md flex items-center justify-between text-[13.5px] font-medium hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Star className="w-[18px] h-[18px]" style={{ color: 'var(--star)' }} />
                  Starred
                </span>
                {sidebar.counts.starred > 0 && (
                  <span className="text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    {sidebar.counts.starred}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => onSelectStream({ type: 'read_later' })}
                style={rowStyle('read_later')}
                className="touch-row w-full px-2.5 py-2 rounded-md flex items-center justify-between text-[13.5px] font-medium hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Bookmark className="w-[18px] h-[18px]" style={{ color: 'var(--accent)' }} />
                  Read Later
                </span>
                {sidebar.counts.readLater > 0 && (
                  <span className="text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    {sidebar.counts.readLater}
                  </span>
                )}
              </button>
            </>
          )}
        </div>

        {/* Feeds & Folders */}
        <div>
          <div className="px-2 mb-1.5 flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                Feeds
              </span>
              {isMobileDrawer && (
                <UnreadMarkReadBadge
                  count={sidebar.counts.allUnread}
                  label="All Articles"
                  pill
                  onMarkRead={() => onMarkStreamRead({ type: 'all' }, 'All Articles')}
                />
              )}
            </div>

            <div className="flex items-center gap-0.5 shrink-0">
              {isMobileDrawer && (
                <>
                  <button
                    type="button"
                    onClick={onOpenAddFeed}
                    title="Add feed or import OPML (a)"
                    aria-label="Add feed"
                    className="touch-icon-btn p-2 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer"
                    style={{ color: 'var(--accent)' }}
                  >
                    <Plus className="w-[18px] h-[18px]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setAddingFolder((v) => !v)}
                    title="New folder"
                    aria-label="New folder"
                    className="touch-icon-btn p-2 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <FolderPlus className="w-[18px] h-[18px]" />
                  </button>
                </>
              )}
              <button
                ref={feedViewBtnRef}
                type="button"
                onClick={toggleFeedViewMenu}
                title="View & sort feeds"
                aria-label="View and sort feeds"
                aria-expanded={Boolean(feedViewMenuPos)}
                aria-haspopup="menu"
                className="touch-icon-btn p-2 md:p-1 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer transition-colors"
                style={{
                  backgroundColor: feedViewMenuPos ? 'var(--bg-hover)' : 'transparent',
                  color: feedViewMenuPos ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                <Eye className="w-[18px] h-[18px] md:w-3.5 md:h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setFeedViewMenuPos(null);
                  (onOpenFeedSettings ?? onOpenPreferences)();
                }}
                title="Manage feeds, folders & tags"
                aria-label="Manage feeds, folders and tags"
                className="touch-icon-btn p-2 md:p-1 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer transition-colors"
                style={{ color: 'var(--text-muted)' }}
              >
                <Settings className="w-[18px] h-[18px] md:w-3.5 md:h-3.5" />
              </button>
            </div>
          </div>

          {addingFolder && (
            <form onSubmit={handleFolderSubmit} className="px-1.5 mb-1.5">
              <input
                type="text"
                autoFocus
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                onBlur={() => {
                  if (!newFolderName.trim()) setAddingFolder(false);
                }}
                placeholder="Folder name, Enter…"
                className="w-full px-2 py-1 text-xs rounded border outline-none"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              />
            </form>
          )}

          <div className="space-y-0.5">
            {visibleFolders.map((folder) => {
              const filteredFolderSubs = sidebar.subscriptions.filter(
                (s) =>
                  s.folderId === folder.id &&
                  (!onlyUnread || s.unreadCount > 0 || s.feedId === activeFeedId)
              );
              const folderSubs = dragItem
                ? filteredFolderSubs
                : sortSidebarSubscriptions(filteredFolderSubs, sidebarSortMode);
              const fKey = `folder:${folder.id}`;
              const isDraggingFolder = dragItem?.kind === 'folder' && dragItem.id === folder.id;
              const isFolderDropInto =
                dropIndicator?.kind === 'folder-into' && dropIndicator.folderId === folder.id;
              const showFolderBefore =
                dropIndicator?.kind === 'folder-before' && dropIndicator.folderId === folder.id;
              const showFolderAfter =
                dropIndicator?.kind === 'folder-after' && dropIndicator.folderId === folder.id;

              return (
                <div key={folder.id}>
                  {showFolderBefore && <DropLine />}
                  <div
                    className="rounded-md transition-colors duration-150"
                    style={{
                      opacity: isDraggingFolder ? 0.4 : 1,
                      backgroundColor: isFolderDropInto ? 'var(--bg-selected)' : 'transparent',
                      boxShadow: isFolderDropInto ? 'inset 0 0 0 1.5px var(--accent)' : 'none',
                    }}
                  >
                    <div
                      draggable
                      onDragStart={(e) => handleFolderDragStart(e, folder.id)}
                      onDragEnd={resetDrag}
                      onDragOver={(e) => handleFolderHeaderDragOver(e, folder.id, folder.collapsed)}
                      onDragLeave={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                          clearHoverExpand();
                          if (
                            (dropIndicator?.kind === 'folder-into' ||
                              dropIndicator?.kind === 'folder-before' ||
                              dropIndicator?.kind === 'folder-after') &&
                            dropIndicator.folderId === folder.id
                          ) {
                            setDropIndicator(null);
                          }
                        }
                      }}
                      onDrop={(e) => handleFolderHeaderDrop(e, folder.id)}
                      style={rowStyle(fKey)}
                      className="touch-row group w-full px-1.5 py-2 md:py-1.5 rounded-md flex items-center justify-between text-[13.5px] md:text-[13px] transition-colors duration-150 hover:bg-[var(--bg-hover)] cursor-grab active:cursor-grabbing"
                    >
                      <div className="flex items-center gap-0.5 min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => onToggleFolderCollapse(folder.id, !folder.collapsed)}
                          aria-label={`${folder.collapsed ? 'Expand' : 'Collapse'} ${folder.name}`}
                          aria-expanded={!folder.collapsed}
                          className="touch-icon-btn p-2 md:p-0.5 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer shrink-0"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <ChevronRight
                            className={`w-[18px] h-[18px] md:w-4 md:h-4 transition-transform duration-150 ${
                              folder.collapsed ? '' : 'rotate-90'
                            }`}
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => onSelectStream({ type: 'folder', id: folder.id })}
                          className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                        >
                          {folder.icon ? (
                            <span
                              aria-hidden="true"
                              className="w-[18px] h-[18px] md:w-4 md:h-4 shrink-0 inline-flex items-center justify-center text-[15px] md:text-[14px] leading-none"
                            >
                              {folder.icon}
                            </span>
                          ) : folder.collapsed ? (
                            <FolderIcon className="w-[18px] h-[18px] md:w-4 md:h-4 shrink-0 opacity-75" />
                          ) : (
                            <FolderOpen className="w-[18px] h-[18px] md:w-4 md:h-4 shrink-0 opacity-75" />
                          )}
                          <span className="truncate font-medium">{folder.name}</span>
                        </button>
                      </div>

                      <UnreadMarkReadBadge
                        count={folder.unreadCount}
                        label={folder.name}
                        active={fKey === activeKey}
                        onMarkRead={() => onMarkStreamRead({ type: 'folder', id: folder.id }, folder.name)}
                      />
                    </div>

                    <div className="accordion-grid" data-open={!folder.collapsed}>
                      <div className="accordion-grid-inner">
                        <div
                          onDragOver={(e) => {
                            if (dragItem?.kind === 'feed' && folderSubs.length === 0) {
                              e.preventDefault();
                              e.stopPropagation();
                              setDropIndicator({ kind: 'folder-into', folderId: folder.id });
                            }
                          }}
                          onDrop={(e) => {
                            if (dragItem?.kind === 'feed' && folderSubs.length === 0) {
                              handleFolderHeaderDrop(e, folder.id);
                            }
                          }}
                          className="ml-3 pl-1.5 border-l space-y-0.5 mt-0.5 pb-0.5"
                          style={{ borderColor: 'var(--border)' }}
                        >
                          {folderSubs.length === 0 && dragItem?.kind === 'feed' && (
                            <div className="px-2 py-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              Drop feed here
                            </div>
                          )}
                          {folderSubs.map((sub) => renderFeedRow(sub, true))}
                        </div>
                      </div>
                    </div>
                  </div>
                  {showFolderAfter && <DropLine />}
                </div>
              );
            })}

            {ungroupedSubs.map((sub) => renderFeedRow(sub, false))}

            {onlyUnread && visibleFolders.length === 0 && ungroupedSubs.length === 0 && sidebar.subscriptions.length > 0 && (
              <div className="px-2.5 py-3 text-xs flex items-center justify-between" style={{ color: 'var(--text-muted)' }}>
                <span>No unread feeds</span>
                <button
                  type="button"
                  onClick={() => onChangeSidebarFilterMode('all')}
                  className="font-medium hover:underline cursor-pointer"
                  style={{ color: 'var(--accent)' }}
                >
                  Show all
                </button>
              </div>
            )}

            {draggingFeed && draggingFeed.folderId !== null && (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  setDropIndicator({ kind: 'root-end' });
                }}
                onDragLeave={() => {
                  if (dropIndicator?.kind === 'root-end') setDropIndicator(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const active = readDragItem(e);
                  resetDrag();
                  if (active?.kind === 'feed') {
                    commitFeedDrop(active.id, null, null, 'end');
                  }
                }}
                className="mt-1.5 px-2.5 py-2 rounded-md border border-dashed text-center text-[11px] font-medium transition-colors duration-150"
                style={{
                  borderColor: dropIndicator?.kind === 'root-end' ? 'var(--accent)' : 'var(--border-strong)',
                  backgroundColor: dropIndicator?.kind === 'root-end' ? 'var(--bg-selected)' : 'transparent',
                  color: dropIndicator?.kind === 'root-end' ? 'var(--accent)' : 'var(--text-muted)',
                }}
              >
                Drop here to remove from folder
              </div>
            )}
          </div>
        </div>

        {/* Smart Streams / Saved Searches */}
        {(sidebar.savedSearches.length > 0 || user.plan === 'pro') && (
          <div>
            <div className="px-2.5 mb-1 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                Smart Streams
              </span>
              <button
                type="button"
                onClick={() => setAddingSearch((v) => !v)}
                title="New saved search (Pro)"
                aria-label="New saved search"
                className="touch-icon-btn p-1 rounded hover:bg-[var(--bg-hover)] cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>

            {addingSearch && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const q = newSearchQuery.trim();
                  const n = (newSearchName.trim() || q).slice(0, 60);
                  if (!q) return;
                  await onCreateSavedSearch(n, q);
                  setNewSearchName('');
                  setNewSearchQuery('');
                  setAddingSearch(false);
                }}
                className="px-2 pb-2 space-y-1.5"
              >
                <input
                  type="text"
                  autoFocus
                  value={newSearchName}
                  onChange={(e) => setNewSearchName(e.target.value)}
                  placeholder="Stream name (optional)…"
                  className="w-full px-2 py-1 text-xs rounded border outline-none"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
                <div className="flex gap-1">
                  <input
                    type="text"
                    required
                    value={newSearchQuery}
                    onChange={(e) => setNewSearchQuery(e.target.value)}
                    placeholder='Query (e.g. "cloudflare" sqlite)'
                    className="flex-1 min-w-0 px-2 py-1 text-xs rounded border outline-none"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <button
                    type="submit"
                    className="px-2 py-1 rounded text-xs font-medium text-white cursor-pointer"
                    style={{ backgroundColor: 'var(--accent)' }}
                  >
                    Save
                  </button>
                </div>
              </form>
            )}

            {sidebar.savedSearches.length > 0 && (
              <div className="space-y-0.5">
                {sidebar.savedSearches.map((ss) => {
                  const sKey = `saved_search:${ss.id}`;
                  return (
                    <div
                      key={ss.id}
                      style={rowStyle(sKey)}
                      className="touch-row group w-full px-2.5 py-2 md:py-1.5 rounded-md flex items-center justify-between gap-1.5 text-[13.5px] md:text-[13px] hover:bg-[var(--bg-hover)]"
                    >
                      <button
                        type="button"
                        onClick={() => onSelectStream({ type: 'saved_search', id: ss.id })}
                        title={`Query: ${ss.query}`}
                        className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <Search className="w-[18px] h-[18px] md:w-4 md:h-4 shrink-0" style={{ color: 'var(--accent)' }} />
                        <span className={`truncate ${ss.unreadCount > 0 ? 'font-medium' : ''}`}>
                          {ss.name}
                        </span>
                      </button>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            if (confirm(`Delete smart stream "${ss.name}"?`)) {
                              void onDeleteSavedSearch(ss.id);
                            }
                          }}
                          title="Delete smart stream"
                          className="hidden group-hover:inline-flex p-1 rounded hover:text-[var(--danger)] cursor-pointer"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                        <UnreadMarkReadBadge
                          count={ss.unreadCount}
                          label={ss.name}
                          onMarkRead={() => onMarkStreamRead({ type: 'saved_search', id: ss.id }, ss.name)}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Tags */}
        {sidebar.tags.length > 0 && (
          <div>
            <div className="px-2.5 mb-1 text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
              Tags
            </div>
            <div className="space-y-0.5">
              {sidebar.tags.map((tag) => {
                const tKey = `tag:${tag.id}`;
                return (
                  <div
                    key={tag.id}
                    style={rowStyle(tKey)}
                    className="group w-full px-2.5 py-1.5 rounded-md flex items-center justify-between gap-1.5 text-[13px] hover:bg-[var(--bg-hover)]"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectStream({ type: 'tag', id: tag.id })}
                      className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <TagIcon className="w-[18px] h-[18px] md:w-4 md:h-4 shrink-0" style={{ color: tag.color }} />
                      <span className="truncate">{tag.name}</span>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          if (confirm(`Delete tag "${tag.name}"?`)) {
                            void onDeleteTag(tag.id);
                          }
                        }}
                        title="Delete tag"
                        className="hidden group-hover:inline-flex p-1 rounded hover:text-[var(--danger)] cursor-pointer"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                      {tag.articleCount > 0 && (
                        <span className="text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
                          {tag.articleCount}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </nav>

      {/* Footer actions (mobile drawer only — desktop uses NavRail + ShellTopBar) */}
      {isMobileDrawer && (
        <div className="border-t p-2 space-y-1 shrink-0" style={{ borderColor: 'var(--border)' }}>
          <div className="grid grid-cols-2 gap-1">
            <button
              type="button"
              onClick={onOpenRules}
              className="touch-action-btn px-2 py-2 rounded-md text-xs flex items-center justify-center gap-1 hover:bg-[var(--bg-hover)] cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
              title="Rules & mute filters"
            >
              <Sliders className="w-[18px] h-[18px]" />
              <span>Rules</span>
            </button>
            <button
              type="button"
              onClick={onOpenPreferences}
              className="touch-action-btn px-2 py-2 rounded-md text-xs flex items-center justify-center gap-1 hover:bg-[var(--bg-hover)] cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
              title="Preferences & OPML"
            >
              <Settings className="w-[18px] h-[18px]" />
              <span>Prefs</span>
            </button>
          </div>

          <div
            className="px-2 py-1.5 flex items-center justify-between gap-2 text-xs border-t pt-2"
            style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
          >
            <span className="truncate font-medium" title={user.email}>
              {user.username}
            </span>
            <div className="flex items-center gap-1 shrink-0">
              {import.meta.env.DEV && onOpenDesignSystem && (
                <a
                  href="/design-system"
                  onClick={(e) => {
                    e.preventDefault();
                    onOpenDesignSystem();
                  }}
                  className="touch-icon-btn p-2 rounded hover:bg-[var(--bg-hover)] transition-colors"
                  style={{ color: 'var(--text-secondary)' }}
                  title="Design System (dev only)"
                  aria-label="Design System"
                >
                  <SwatchBook className="w-[18px] h-[18px]" />
                </a>
              )}
              {user.isAdmin && (
                <a
                  href="/admin"
                  onClick={(e) => {
                    e.preventDefault();
                    onOpenAdmin();
                  }}
                  className="touch-icon-btn p-2 rounded hover:bg-[var(--bg-hover)] transition-colors"
                  style={{ color: 'var(--accent)' }}
                  title="Admin dashboard"
                  aria-label="Admin dashboard"
                >
                  <Shield className="w-[18px] h-[18px]" />
                </a>
              )}
              <a
                href="/pricing"
                onClick={(e) => {
                  e.preventDefault();
                  onOpenPricing();
                }}
                className="px-1.5 py-0.5 rounded text-[11px] font-medium hover:bg-[var(--bg-hover)] transition-colors capitalize"
                style={{
                  backgroundColor: user.plan === 'free' ? 'transparent' : 'var(--accent-subtle)',
                  color: user.plan === 'free' ? 'var(--text-secondary)' : 'var(--accent)',
                }}
                title="View plans & pricing"
              >
                {user.plan === 'free' ? 'Plans' : user.plan}
              </a>
              <button
                type="button"
                onClick={onLogout}
                title="Sign out"
                aria-label="Sign out"
                className="touch-icon-btn p-2 rounded hover:bg-[var(--bg-hover)] hover:text-[var(--danger)] cursor-pointer"
              >
                <LogOut className="w-[18px] h-[18px]" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Portaled Feed View & Sort Popover (escapes .shell-sidebar translucent vars & overflow) */}
      {feedViewMenuPos &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={feedViewMenuRef}
            role="menu"
            aria-label="Feed view and sort options"
            data-ui-region="Feed View Popover"
            data-ui-group="overlay"
            className="fixed z-50 w-[220px] rounded-xl border p-2.5 space-y-2.5 shadow-xl modal-panel-enter"
            style={{
              left: feedViewMenuPos.left,
              top: feedViewMenuPos.top,
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          >
            <div className="space-y-1.5">
              <div
                className="px-1 text-[11px] font-semibold uppercase tracking-wide"
                style={{ color: 'var(--text-muted)' }}
              >
                Show feeds
              </div>
              <div
                data-ui-region="Filter Switcher"
                data-ui-group="control"
                className="grid grid-cols-2 p-0.5 rounded-md border text-xs"
                style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
              >
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={sidebarFilterMode === 'unread'}
                  onClick={() => onChangeSidebarFilterMode('unread')}
                  className="min-h-8 md:min-h-0 py-1.5 md:py-1 rounded font-medium leading-none cursor-pointer transition-colors"
                  style={{
                    backgroundColor:
                      sidebarFilterMode === 'unread' ? 'var(--bg-surface)' : 'transparent',
                    color:
                      sidebarFilterMode === 'unread' ? 'var(--accent)' : 'var(--text-secondary)',
                    boxShadow:
                      sidebarFilterMode === 'unread' ? '0 1px 2px rgba(0,0,0,0.08)' : undefined,
                  }}
                >
                  Unread
                </button>
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={sidebarFilterMode === 'all'}
                  onClick={() => onChangeSidebarFilterMode('all')}
                  className="min-h-8 md:min-h-0 py-1.5 md:py-1 rounded font-medium leading-none cursor-pointer transition-colors"
                  style={{
                    backgroundColor:
                      sidebarFilterMode === 'all' ? 'var(--bg-surface)' : 'transparent',
                    color:
                      sidebarFilterMode === 'all' ? 'var(--accent)' : 'var(--text-secondary)',
                    boxShadow:
                      sidebarFilterMode === 'all' ? '0 1px 2px rgba(0,0,0,0.08)' : undefined,
                  }}
                >
                  All
                </button>
              </div>
            </div>

            <div className="pt-2 border-t space-y-0.5" style={{ borderColor: 'var(--border)' }}>
              <div
                className="px-1 pb-1 text-[11px] font-semibold uppercase tracking-wide"
                style={{ color: 'var(--text-muted)' }}
              >
                Sort by
              </div>
              <button
                type="button"
                role="menuitemradio"
                aria-checked={sidebarSortMode === 'unread'}
                onClick={() => {
                  onChangeSidebarSortMode('unread');
                  setFeedViewMenuPos(null);
                }}
                className="touch-row w-full px-2 py-1.5 rounded-md text-xs font-medium flex items-center justify-between gap-2 hover:bg-[var(--bg-hover)] cursor-pointer transition-colors"
                style={{
                  color:
                    sidebarSortMode === 'unread' ? 'var(--accent)' : 'var(--text-primary)',
                }}
              >
                <span className="flex items-center gap-2">
                  <ArrowDownWideNarrow className="w-3.5 h-3.5 shrink-0" />
                  <span>Unread count</span>
                </span>
                {sidebarSortMode === 'unread' && <Check className="w-3.5 h-3.5 shrink-0" />}
              </button>
              <button
                type="button"
                role="menuitemradio"
                aria-checked={sidebarSortMode === 'alpha'}
                onClick={() => {
                  onChangeSidebarSortMode('alpha');
                  setFeedViewMenuPos(null);
                }}
                className="touch-row w-full px-2 py-1.5 rounded-md text-xs font-medium flex items-center justify-between gap-2 hover:bg-[var(--bg-hover)] cursor-pointer transition-colors"
                style={{
                  color:
                    sidebarSortMode === 'alpha' ? 'var(--accent)' : 'var(--text-primary)',
                }}
              >
                <span className="flex items-center gap-2">
                  <ArrowDownAZ className="w-3.5 h-3.5 shrink-0" />
                  <span>Name (A–Z)</span>
                </span>
                {sidebarSortMode === 'alpha' && <Check className="w-3.5 h-3.5 shrink-0" />}
              </button>
            </div>
          </div>,
          document.body
        )}
    </aside>
  );
};
