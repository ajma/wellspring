import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  Rss,
  Folder,
  Tag as TagIcon,
  Inbox,
  Star,
  Bookmark,
  LayoutDashboard,
  Sliders,
  Plus,
  X,
} from 'lucide-react';
import type { SidebarSnapshot, StreamTarget } from '../../shared/types';

export type QuickAccessScope = 'all' | 'feeds' | 'folders_tags';

interface QuickItem {
  id: string;
  label: string;
  sublabel: string;
  badge?: number;
  icon: React.ReactNode;
  onSelect: () => void;
}

interface QuickAccessModalProps {
  scope: QuickAccessScope;
  sidebar: SidebarSnapshot;
  onNavigate: (target: StreamTarget) => void;
  onOpenAddFeed: () => void;
  onOpenRules: () => void;
  onClose: () => void;
}

export const QuickAccessModal: React.FC<QuickAccessModalProps> = ({
  scope,
  sidebar,
  onNavigate,
  onOpenAddFeed,
  onOpenRules,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);

  const items = useMemo<QuickItem[]>(() => {
    const list: QuickItem[] = [];

    if (scope === 'all') {
      list.push(
        {
          id: 'nav:dashboard',
          label: 'Dashboard',
          sublabel: 'Section (g then d)',
          icon: <LayoutDashboard className="w-4 h-4" />,
          onSelect: () => onNavigate({ type: 'dashboard' }),
        },
        {
          id: 'nav:all',
          label: 'All Articles',
          sublabel: 'Section (g then a)',
          badge: sidebar.counts.allUnread,
          icon: <Inbox className="w-4 h-4" />,
          onSelect: () => onNavigate({ type: 'all' }),
        },
        {
          id: 'nav:starred',
          label: 'Starred',
          sublabel: 'Section (g then f)',
          badge: sidebar.counts.starred,
          icon: <Star className="w-4 h-4" style={{ color: 'var(--star)' }} />,
          onSelect: () => onNavigate({ type: 'starred' }),
        },
        {
          id: 'nav:read_later',
          label: 'Read Later',
          sublabel: 'Section (g then l)',
          badge: sidebar.counts.readLater,
          icon: <Bookmark className="w-4 h-4" style={{ color: 'var(--accent)' }} />,
          onSelect: () => onNavigate({ type: 'read_later' }),
        },
        {
          id: 'act:add',
          label: 'Add feed / Import OPML',
          sublabel: 'Action (a)',
          icon: <Plus className="w-4 h-4" style={{ color: 'var(--accent)' }} />,
          onSelect: onOpenAddFeed,
        },
        {
          id: 'act:rules',
          label: 'Rules & Mute Filters',
          sublabel: 'Settings',
          icon: <Sliders className="w-4 h-4" />,
          onSelect: onOpenRules,
        }
      );
    }

    if (scope === 'all' || scope === 'folders_tags') {
      for (const folder of sidebar.folders) {
        list.push({
          id: `folder:${folder.id}`,
          label: folder.name,
          sublabel: 'Folder',
          badge: folder.unreadCount,
          icon: <Folder className="w-4 h-4" />,
          onSelect: () => onNavigate({ type: 'folder', id: folder.id }),
        });
      }
      for (const tag of sidebar.tags) {
        list.push({
          id: `tag:${tag.id}`,
          label: tag.name,
          sublabel: 'Tag',
          badge: tag.articleCount,
          icon: <TagIcon className="w-4 h-4" style={{ color: tag.color }} />,
          onSelect: () => onNavigate({ type: 'tag', id: tag.id }),
        });
      }
      for (const ss of sidebar.savedSearches) {
        list.push({
          id: `saved_search:${ss.id}`,
          label: ss.name,
          sublabel: `Smart stream · "${ss.query}"`,
          badge: ss.unreadCount,
          icon: <Search className="w-4 h-4" style={{ color: 'var(--accent)' }} />,
          onSelect: () => onNavigate({ type: 'saved_search', id: ss.id }),
        });
      }
    }

    if (scope === 'all' || scope === 'feeds') {
      for (const sub of sidebar.subscriptions) {
        list.push({
          id: `feed:${sub.feedId}`,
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

    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (item) =>
        item.label.toLowerCase().includes(q) || item.sublabel.toLowerCase().includes(q)
    );
  }, [scope, sidebar, query, onNavigate, onOpenAddFeed, onOpenRules]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query, scope]);

  const placeholder =
    scope === 'feeds'
      ? 'Jump to a feed…'
      : scope === 'folders_tags'
      ? 'Jump to a folder or tag…'
      : 'Quick Access — jump to any feed, folder, tag, or section…';

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || (e.ctrlKey && e.key === 'n')) {
      e.preventDefault();
      setActiveIdx((i) => Math.min(items.length - 1, i + 1));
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
      className="fixed inset-0 z-50 flex items-start justify-center pt-[14vh] px-4 bg-black/45"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl border overflow-hidden"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-strong)',
          boxShadow: 'var(--shadow-modal)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="px-4 py-3 border-b flex items-center gap-3"
          style={{ borderColor: 'var(--border)' }}
        >
          <Search className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            className="flex-1 bg-transparent text-sm outline-none"
            style={{ color: 'var(--text-primary)' }}
          />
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

        <div className="max-h-80 overflow-y-auto p-1.5">
          {items.length === 0 ? (
            <div className="py-8 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              No matching feeds, folders, or tags.
            </div>
          ) : (
            items.map((item, idx) => {
              const selected = idx === activeIdx;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => {
                    onClose();
                    item.onSelect();
                  }}
                  className="w-full px-3 py-2 rounded-lg flex items-center justify-between gap-3 text-left cursor-pointer"
                  style={{
                    backgroundColor: selected ? 'var(--bg-selected)' : 'transparent',
                    color: selected ? 'var(--accent)' : 'var(--text-primary)',
                  }}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="shrink-0 opacity-80">{item.icon}</span>
                    <div className="min-w-0">
                      <div className="text-sm font-medium truncate">{item.label}</div>
                      <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                        {item.sublabel}
                      </div>
                    </div>
                  </div>
                  {typeof item.badge === 'number' && item.badge > 0 && (
                    <span
                      className="px-2 py-0.5 rounded-full text-xs font-semibold tabular-nums shrink-0"
                      style={{ backgroundColor: 'var(--bg-chrome)', color: 'var(--text-secondary)' }}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
