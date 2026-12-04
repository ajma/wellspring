import React from 'react';
import {
  PanelLeft,
  Menu,
  Search,
  BookmarkPlus,
  X,
  Plus,
  Shield,
  CircleHelp,
} from 'lucide-react';
import type { User } from '../../shared/types';

interface ShellTopBarProps {
  user: User;
  sidebarCollapsed: boolean;
  activeSearchQuery: string;
  searchScopeLabel: string | null;
  onToggleSidebar: () => void;
  onOpenSearch: () => void;
  onClearSearch: () => void;
  onSaveSearch?: (query: string) => void;
  onOpenAddFeed: () => void;
  onOpenHelp: () => void;
  isHelpActive?: boolean;
  onOpenAdmin: () => void;
}

export const ShellTopBar: React.FC<ShellTopBarProps> = ({
  user,
  sidebarCollapsed,
  activeSearchQuery,
  searchScopeLabel,
  onToggleSidebar,
  onOpenSearch,
  onClearSearch,
  onSaveSearch,
  onOpenAddFeed,
  onOpenHelp,
  isHelpActive = false,
  onOpenAdmin,
}) => {
  const isMac =
    typeof navigator !== 'undefined' &&
    /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);
  const shortcutLabel = isMac ? '⌘K' : 'Ctrl K';
  const placeholder = searchScopeLabel
    ? `Search ${searchScopeLabel} or jump…`
    : 'Search Wellspring or jump…';
  const hasActiveSearch = activeSearchQuery.trim().length > 0;

  return (
    <div
      data-ui-region="Top Bar"
      data-ui-group="shell"
      className="h-12 md:h-10 px-2 md:px-0 flex items-center justify-between gap-2 shrink-0 select-none"
      style={{
        backgroundColor: 'transparent',
        color: 'var(--shell-rail-text)',
      }}
    >
      {/* Left zone: mobile menu button OR desktop sidebar toggle centered directly above the 68px nav rail */}
      <div className="flex items-center md:justify-center md:w-[68px] shrink-0">
        <button
          type="button"
          onClick={onToggleSidebar}
          title={sidebarCollapsed ? 'Show sidebar (u)' : 'Hide sidebar (u)'}
          aria-label={sidebarCollapsed ? 'Show sidebar' : 'Hide sidebar'}
          className="touch-icon-btn p-2 md:p-1.5 rounded-md cursor-pointer transition-colors hover:bg-[var(--shell-rail-hover)]"
          style={{ color: 'var(--shell-rail-muted)' }}
        >
          <Menu className="w-5 h-5 md:hidden" />
          <PanelLeft className="w-4 h-4 hidden md:block" />
        </button>
      </div>

      {/* Center zone: Global Search Box (Slack-style translucent bar in Top Bar) */}
      <div className="flex-1 flex items-center justify-center min-w-0 md:px-2">
        <div
          data-ui-region="Global Search Bar"
          data-ui-group="control"
          className="shell-search-trigger flex items-center gap-1.5 rounded-[6px] border transition-colors w-full md:max-w-[560px] h-8 md:h-7 px-2.5"
          style={
            hasActiveSearch
              ? {
                  borderColor: 'var(--shell-notif-bg)',
                  backgroundColor: 'var(--shell-search-bg-hover)',
                }
              : undefined
          }
        >
          <button
            type="button"
            onClick={onOpenSearch}
            className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer"
            title={`Search & quick actions (${shortcutLabel})`}
          >
            <Search
              className="w-3.5 h-3.5 shrink-0"
              style={{ color: hasActiveSearch ? 'var(--shell-rail-text)' : 'var(--shell-search-text)' }}
            />
            {hasActiveSearch ? (
              <span
                className="truncate text-xs md:text-[13px] font-medium"
                style={{ color: 'var(--shell-rail-text)' }}
              >
                {activeSearchQuery}
                {searchScopeLabel && (
                  <span className="font-normal ml-1.5" style={{ color: 'var(--shell-search-text)' }}>
                    in {searchScopeLabel}
                  </span>
                )}
              </span>
            ) : (
              <span className="truncate text-xs md:text-[13px]" style={{ color: 'var(--shell-search-text)' }}>
                {placeholder}
              </span>
            )}
          </button>

          {hasActiveSearch ? (
            <div className="flex items-center gap-0.5 shrink-0">
              {onSaveSearch && (
                <button
                  type="button"
                  onClick={() => onSaveSearch(activeSearchQuery.trim())}
                  title="Save as Smart Stream (Pro)"
                  className="p-1 rounded hover:bg-[var(--shell-rail-hover)] cursor-pointer inline-flex items-center gap-1 text-[11px] font-medium"
                  style={{ color: 'var(--shell-rail-text)' }}
                >
                  <BookmarkPlus className="w-3.5 h-3.5" />
                  <span className="hidden lg:inline">Save</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClearSearch}
                title="Clear search"
                aria-label="Clear search"
                className="p-1 rounded hover:bg-[var(--shell-rail-hover)] cursor-pointer"
                style={{ color: 'var(--shell-search-text)' }}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <span
              className="hidden md:inline-flex items-center shrink-0 px-1.5 py-0.5 rounded text-[10px] font-mono leading-none"
              style={{
                backgroundColor: 'var(--shell-rail-hover)',
                color: 'var(--shell-search-text)',
                border: '1px solid var(--shell-rail-border)',
              }}
            >
              {shortcutLabel}
            </span>
          )}
        </div>
      </div>

      {/* Right zone: Mobile quick add feed; Desktop utility icons */}
      <div className="flex items-center justify-end gap-1 md:w-[68px] shrink-0 md:pr-2.5">
        <button
          type="button"
          onClick={onOpenAddFeed}
          title="Add feed or import OPML"
          aria-label="Add feed"
          className="md:hidden touch-icon-btn p-2 rounded-md cursor-pointer transition-colors hover:bg-[var(--shell-rail-hover)]"
          style={{ color: 'var(--shell-rail-text)' }}
        >
          <Plus className="w-5 h-5" />
        </button>

        {user.isAdmin && (
          <a
            href="/admin"
            onClick={(e) => {
              e.preventDefault();
              onOpenAdmin();
            }}
            title="Admin dashboard"
            aria-label="Admin dashboard"
            className="hidden md:inline-flex items-center justify-center w-7 h-7 rounded-md cursor-pointer transition-colors hover:bg-[var(--shell-rail-hover)]"
            style={{ color: 'var(--shell-rail-text)' }}
          >
            <Shield className="w-4 h-4" />
          </a>
        )}

        <a
          href="/help"
          onClick={(e) => {
            e.preventDefault();
            onOpenHelp();
          }}
          title="Help Center"
          aria-label="Help Center"
          aria-current={isHelpActive ? 'page' : undefined}
          className="hidden md:inline-flex items-center justify-center w-7 h-7 rounded-md cursor-pointer transition-colors hover:bg-[var(--shell-rail-hover)]"
          style={{
            backgroundColor: isHelpActive ? 'var(--shell-rail-active)' : 'transparent',
            color: isHelpActive ? 'var(--shell-rail-text)' : 'var(--shell-rail-muted)',
          }}
        >
          <CircleHelp className="w-4 h-4" />
        </a>
      </div>
    </div>
  );
};
