import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  Rss,
  Folder,
  Tag as TagIcon,
  Inbox,
  Star,
  Bookmark,
  BookmarkPlus,
  LayoutDashboard,
  Sliders,
  Plus,
  RefreshCw,
  CheckCheck,
  Settings,
  Globe,
  CornerDownLeft,
  X,
} from 'lucide-react';
import type { SidebarSnapshot, StreamTarget } from '../../shared/types';

export type QuickAccessScope = 'all' | 'feeds' | 'folders_tags';

interface QuickItem {
  id: string;
  section: 'Full-text search' | 'Quick actions' | 'Jump to';
  label: string;
  sublabel: string;
  badge?: number;
  enterHint?: boolean;
  icon: React.ReactNode;
  onSelect: () => void;
}

interface QuickAccessModalProps {
  scope: QuickAccessScope;
  initialQuery?: string;
  activeSearchQuery: string;
  activeStream: StreamTarget;
  streamTitle: string;
  sidebar: SidebarSnapshot;
  onSearchInCurrentStream: (query: string) => void;
  onSearchAllArticles: (query: string) => void;
  onClearSearch: () => void;
  onSaveSearch?: (query: string) => void;
  onNavigate: (target: StreamTarget) => void;
  onRefresh: () => void;
  onMarkAllRead: () => void;
  onOpenAddFeed: () => void;
  onOpenRules: () => void;
  onOpenPreferences: () => void;
  onClose: () => void;
}

function getScopeKindLabel(stream: StreamTarget): string | null {
  switch (stream.type) {
    case 'feed':
      return 'feed';
    case 'folder':
      return 'folder';
    case 'tag':
      return 'tag';
    case 'starred':
      return 'starred articles';
    case 'read_later':
      return 'Read Later';
    default:
      return null;
  }
}

export const QuickAccessModal: React.FC<QuickAccessModalProps> = ({
  scope,
  initialQuery = '',
  activeSearchQuery,
  activeStream,
  streamTitle,
  sidebar,
  onSearchInCurrentStream,
  onSearchAllArticles,
  onClearSearch,
  onSaveSearch,
  onNavigate,
  onRefresh,
  onMarkAllRead,
  onOpenAddFeed,
  onOpenRules,
  onOpenPreferences,
  onClose,
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<Map<number, HTMLButtonElement>>(new Map());

  const scopeKindLabel = getScopeKindLabel(activeStream);
  const isScopedStream = scopeKindLabel !== null;

  useEffect(() => {
    const input = inputRef.current;
    if (input) {
      input.focus();
      if (initialQuery) input.select();
    }
  }, [initialQuery]);

  const items = useMemo<QuickItem[]>(() => {
    const trimmed = query.trim();
    const q = trimmed.toLowerCase();

    // 1. Full-text search rows (only execute on Enter or click — never while typing)
    const searchRows: QuickItem[] = [];
    if (trimmed.length > 0) {
      if (isScopedStream) {
        searchRows.push({
          id: 'fts:scoped',
          section: 'Full-text search',
          label: `Search “${trimmed}” in ${streamTitle}`,
          sublabel: `Full-text search in current ${scopeKindLabel}`,
          enterHint: true,
          icon: <Search className="w-4 h-4" style={{ color: 'var(--accent)' }} />,
          onSelect: () => onSearchInCurrentStream(trimmed),
        });
      }
      searchRows.push({
        id: 'fts:all',
        section: 'Full-text search',
        label: `Search “${trimmed}” in all articles`,
        sublabel: 'Full-text search across every subscribed feed',
        enterHint: !isScopedStream,
        icon: <Globe className="w-4 h-4" style={{ color: 'var(--accent)' }} />,
        onSelect: () => onSearchAllArticles(trimmed),
      });
      if (onSaveSearch) {
        searchRows.push({
          id: 'fts:save',
          section: 'Full-text search',
          label: `Save “${trimmed}” as Smart Stream`,
          sublabel: 'Pin live full-text search in your sidebar',
          icon: <BookmarkPlus className="w-4 h-4" style={{ color: 'var(--accent)' }} />,
          onSelect: () => onSaveSearch(trimmed),
        });
      }
    } else if (activeSearchQuery.trim()) {
      searchRows.push({
        id: 'fts:clear',
        section: 'Full-text search',
        label: `Clear active search “${activeSearchQuery}”`,
        sublabel: 'Return to unfiltered articles',
        icon: <X className="w-4 h-4" style={{ color: 'var(--text-muted)' }} />,
        onSelect: onClearSearch,
      });
    }

    // 2. Quick Actions
    const actionItems: QuickItem[] = [];
    if (scope === 'all') {
      actionItems.push(
        {
          id: 'act:add',
          section: 'Quick actions',
          label: 'Add feed or import OPML',
          sublabel: 'Subscribe to a feed, website, or OPML file',
          icon: <Plus className="w-4 h-4" style={{ color: 'var(--accent)' }} />,
          onSelect: onOpenAddFeed,
        },
        {
          id: 'act:refresh',
          section: 'Quick actions',
          label: 'Refresh feeds',
          sublabel: 'Fetch new articles now',
          icon: <RefreshCw className="w-4 h-4" />,
          onSelect: onRefresh,
        }
      );
      if (activeStream.type !== 'dashboard') {
        actionItems.push({
          id: 'act:mark_all_read',
          section: 'Quick actions',
          label: `Mark all read in ${streamTitle}`,
          sublabel: 'Clear unread articles in this stream',
          icon: <CheckCheck className="w-4 h-4" style={{ color: 'var(--accent)' }} />,
          onSelect: onMarkAllRead,
        });
      }
      actionItems.push(
        {
          id: 'act:rules',
          section: 'Quick actions',
          label: 'Rules & Mute Filters',
          sublabel: 'Auto-tag, star, or mute matching articles',
          icon: <Sliders className="w-4 h-4" />,
          onSelect: onOpenRules,
        },
        {
          id: 'act:prefs',
          section: 'Quick actions',
          label: 'Preferences & App Sync',
          sublabel: 'Theme, reading layout, Fever API, OPML export',
          icon: <Settings className="w-4 h-4" />,
          onSelect: onOpenPreferences,
        }
      );
    }

    // 3. Jump to sections, folders, tags, saved searches, and feeds
    const jumpItems: QuickItem[] = [];
    if (scope === 'all') {
      jumpItems.push(
        {
          id: 'nav:dashboard',
          section: 'Jump to',
          label: 'Dashboard',
          sublabel: 'Home overview, popular articles & suggestions',
          icon: <LayoutDashboard className="w-4 h-4" />,
          onSelect: () => onNavigate({ type: 'dashboard' }),
        },
        {
          id: 'nav:all',
          section: 'Jump to',
          label: 'All Articles',
          sublabel: 'Every subscribed feed',
          badge: sidebar.counts.allUnread,
          icon: <Inbox className="w-4 h-4" />,
          onSelect: () => onNavigate({ type: 'all' }),
        },
        {
          id: 'nav:starred',
          section: 'Jump to',
          label: 'Starred',
          sublabel: 'Saved favorite articles',
          badge: sidebar.counts.starred,
          icon: <Star className="w-4 h-4" style={{ color: 'var(--star)' }} />,
          onSelect: () => onNavigate({ type: 'starred' }),
        },
        {
          id: 'nav:read_later',
          section: 'Jump to',
          label: 'Read Later',
          sublabel: 'Reading queue',
          badge: sidebar.counts.readLater,
          icon: <Bookmark className="w-4 h-4" style={{ color: 'var(--accent)' }} />,
          onSelect: () => onNavigate({ type: 'read_later' }),
        }
      );
    }

    if (scope === 'all' || scope === 'folders_tags') {
      for (const folder of sidebar.folders) {
        jumpItems.push({
          id: `folder:${folder.id}`,
          section: 'Jump to',
          label: folder.name,
          sublabel: 'Folder',
          badge: folder.unreadCount,
          icon: folder.icon ? (
            <span
              aria-hidden="true"
              className="w-4 h-4 inline-flex items-center justify-center text-sm leading-none"
            >
              {folder.icon}
            </span>
          ) : (
            <Folder className="w-4 h-4" />
          ),
          onSelect: () => onNavigate({ type: 'folder', id: folder.id }),
        });
      }
      for (const ss of sidebar.savedSearches) {
        jumpItems.push({
          id: `saved_search:${ss.id}`,
          section: 'Jump to',
          label: ss.name,
          sublabel: `Smart stream · "${ss.query}"`,
          badge: ss.unreadCount,
          icon: <Search className="w-4 h-4" style={{ color: 'var(--accent)' }} />,
          onSelect: () => onNavigate({ type: 'saved_search', id: ss.id }),
        });
      }
      for (const tag of sidebar.tags) {
        jumpItems.push({
          id: `tag:${tag.id}`,
          section: 'Jump to',
          label: tag.name,
          sublabel: 'Tag',
          badge: tag.articleCount,
          icon: <TagIcon className="w-4 h-4" style={{ color: tag.color }} />,
          onSelect: () => onNavigate({ type: 'tag', id: tag.id }),
        });
      }
    }

    if (scope === 'all' || scope === 'feeds') {
      for (const sub of sidebar.subscriptions) {
        jumpItems.push({
          id: `feed:${sub.feedId}`,
          section: 'Jump to',
          label: sub.title,
          sublabel: sub.url,
          badge: sub.unreadCount,
          icon: sub.iconUrl ? (
            <img src={sub.iconUrl} alt="" className="w-4 h-4 rounded-sm object-cover" />
          ) : (
            <Rss className="w-4 h-4" />
          ),
          onSelect: () => onNavigate({ type: 'feed', id: sub.feedId }),
        });
      }
    }

    const matchesQuery = (item: QuickItem) =>
      !q || item.label.toLowerCase().includes(q) || item.sublabel.toLowerCase().includes(q);

    const filteredActions = actionItems.filter(matchesQuery);
    const filteredJumps = jumpItems.filter(matchesQuery);

    // Section order: Quick actions -> Jump to -> Full-text search
    return [...filteredActions, ...filteredJumps, ...searchRows];
  }, [
    query,
    scope,
    isScopedStream,
    scopeKindLabel,
    streamTitle,
    activeStream.type,
    activeSearchQuery,
    sidebar,
    onSearchInCurrentStream,
    onSearchAllArticles,
    onClearSearch,
    onSaveSearch,
    onNavigate,
    onRefresh,
    onMarkAllRead,
    onOpenAddFeed,
    onOpenRules,
    onOpenPreferences,
  ]);

  useEffect(() => {
    void query;
    void scope;
    setActiveIdx(0);
  }, [query, scope]);

  useEffect(() => {
    const el = itemRefs.current.get(activeIdx);
    el?.scrollIntoView({ block: 'nearest' });
  }, [activeIdx]);

  const placeholder =
    scope === 'feeds'
      ? 'Jump to a feed…'
      : scope === 'folders_tags'
      ? 'Jump to a folder or tag…'
      : isScopedStream
      ? `Search ${streamTitle}, all articles, or run an action…`
      : 'Search all articles, jump to a feed, or run an action…';

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || (e.ctrlKey && e.key === 'n')) {
      e.preventDefault();
      setActiveIdx((i) => Math.min(Math.max(0, items.length - 1), i + 1));
    } else if (e.key === 'ArrowUp' || (e.ctrlKey && e.key === 'p')) {
      e.preventDefault();
      setActiveIdx((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = items[activeIdx];
      if (target) {
        onClose();
        target.onSelect();
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-3 sm:pt-[9vh] px-3 sm:px-4 bg-black/45 modal-backdrop-enter"
      onClick={onClose}
    >
      <div
        data-ui-region="Command Palette"
        data-ui-group="overlay"
        className="w-full max-w-xl rounded-xl border overflow-hidden modal-panel-enter"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-strong)',
          boxShadow: 'var(--shadow-modal)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search input header */}
        <div
          className="px-3.5 sm:px-4 py-2.5 sm:py-3 border-b flex items-center gap-2.5"
          style={{ borderColor: 'var(--border)' }}
        >
          <Search className="w-[18px] h-[18px] md:w-4 md:h-4 shrink-0" style={{ color: 'var(--accent)' }} />
          <input
            ref={inputRef}
            type="text"
            enterKeyHint="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            className="flex-1 bg-transparent text-sm outline-none min-w-0"
            style={{ color: 'var(--text-primary)' }}
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              className="touch-icon-btn p-1 rounded hover:bg-[var(--bg-hover)] cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
              aria-label="Clear input"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <kbd className="hidden md:inline-flex">Esc</kbd>
          <button
            type="button"
            onClick={onClose}
            className="md:hidden touch-icon-btn p-1.5 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer"
            style={{ color: 'var(--text-muted)' }}
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Grouped results list */}
        <div className="max-h-[65dvh] sm:max-h-[24rem] overflow-y-auto p-1.5">
          {items.length === 0 ? (
            <div className="py-8 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              No matching feeds, folders, tags, or actions.
            </div>
          ) : (
            items.map((item, idx) => {
              const selected = idx === activeIdx;
              const prevSection = idx > 0 ? items[idx - 1].section : null;
              const showHeader = item.section !== prevSection;

              return (
                <React.Fragment key={item.id}>
                  {showHeader && (
                    <div
                      className={`px-3 text-[11px] font-semibold uppercase tracking-wider ${
                        idx === 0 ? 'pt-1 pb-1' : 'pt-2.5 pb-1'
                      }`}
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {item.section}
                    </div>
                  )}
                  <button
                    ref={(el) => {
                      if (el) itemRefs.current.set(idx, el);
                      else itemRefs.current.delete(idx);
                    }}
                    type="button"
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => {
                      onClose();
                      item.onSelect();
                    }}
                    className="touch-row w-full px-3 py-2 rounded-lg flex items-center justify-between gap-3 text-left cursor-pointer"
                    style={{
                      backgroundColor: selected ? 'var(--bg-selected)' : 'transparent',
                      color: selected ? 'var(--accent)' : 'var(--text-primary)',
                    }}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="shrink-0 opacity-85">{item.icon}</span>
                      <div className="min-w-0">
                        <div className="text-sm font-medium truncate">{item.label}</div>
                        <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                          {item.sublabel}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {typeof item.badge === 'number' && item.badge > 0 && (
                        <span
                          className="px-2 py-0.5 rounded-full text-xs font-semibold tabular-nums"
                          style={{ backgroundColor: 'var(--bg-chrome)', color: 'var(--text-secondary)' }}
                        >
                          {item.badge}
                        </span>
                      )}
                      {selected && item.enterHint && (
                        <span
                          className="hidden md:inline-flex items-center gap-1 text-[11px]"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <CornerDownLeft className="w-3.5 h-3.5" />
                        </span>
                      )}
                    </div>
                  </button>
                </React.Fragment>
              );
            })
          )}
        </div>

        {/* Desktop keyboard footer hint (hidden on mobile) */}
        <div
          className="hidden md:flex items-center justify-between px-4 py-2 border-t text-[11px]"
          style={{
            backgroundColor: 'var(--bg-chrome)',
            borderColor: 'var(--border)',
            color: 'var(--text-muted)',
          }}
        >
          <span>Press Enter to run full-text search — typing filters quick jump &amp; actions</span>
          <div className="flex items-center gap-2">
            <span>
              <kbd>↑</kbd> <kbd>↓</kbd> navigate
            </span>
            <span>
              <kbd>↵</kbd> select
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
