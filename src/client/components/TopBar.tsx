import React from 'react';
import {
  PanelLeft,
  Menu,
  Search,
  RefreshCw,
  CheckCheck,
  List,
  AlignJustify,
  Columns2,
  LayoutGrid,
  Newspaper,
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  BookmarkPlus,
  FileText,
  X,
} from 'lucide-react';
import type { FilterMode, SortOrder, ViewMode } from '../../shared/types';

interface TopBarProps {
  streamTitle: string;
  unreadCount?: number;
  viewMode: ViewMode;
  filterMode: FilterMode;
  sortOrder: SortOrder;
  activeSearchQuery: string;
  searchScopeLabel: string | null; // e.g. feed/folder name when scoped, null on All/Dashboard
  refreshing: boolean;
  isDashboard: boolean;
  onToggleSidebar: () => void;
  onChangeView: (view: ViewMode) => void;
  onChangeFilter: (filter: FilterMode) => void;
  onToggleSort: () => void;
  onOpenSearch: () => void;
  onClearSearch: () => void;
  onSaveSearch?: (query: string) => void;
  feedAlwaysExtract?: boolean | null;
  onToggleFeedAlwaysExtract?: () => void;
  onRefresh: () => void;
  onMarkAllRead: () => void;
}

const VIEW_BUTTONS: Array<{
  mode: ViewMode;
  keyNum: string;
  label: string;
  mobileVisible: boolean;
  Icon: React.FC<{ className?: string }>;
}> = [
  { mode: 'list', keyNum: '1', label: 'List view (1)', mobileVisible: true, Icon: List },
  { mode: 'expanded', keyNum: '2', label: 'Expanded view (2)', mobileVisible: true, Icon: AlignJustify },
  { mode: 'column', keyNum: '3', label: 'Column view (3)', mobileVisible: false, Icon: Columns2 },
  { mode: 'card', keyNum: '4', label: 'Card view (4)', mobileVisible: true, Icon: LayoutGrid },
  { mode: 'magazine', keyNum: '5', label: 'Magazine view (5)', mobileVisible: true, Icon: Newspaper },
];

export const TopBar: React.FC<TopBarProps> = ({
  streamTitle,
  unreadCount,
  viewMode,
  filterMode,
  sortOrder,
  activeSearchQuery,
  searchScopeLabel,
  refreshing,
  isDashboard,
  onToggleSidebar,
  onChangeView,
  onChangeFilter,
  onToggleSort,
  onOpenSearch,
  onClearSearch,
  onSaveSearch,
  feedAlwaysExtract = null,
  onToggleFeedAlwaysExtract,
  onRefresh,
  onMarkAllRead,
}) => {
  const isMac =
    typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);
  const shortcutLabel = isMac ? '⌘K' : 'Ctrl K';
  const placeholder = searchScopeLabel ? `Search ${searchScopeLabel} or jump…` : 'Search Wellspring or jump…';
  const hasActiveSearch = activeSearchQuery.trim().length > 0;

  const renderDesktopSearchBar = () => (
    <div
      className="flex items-center gap-1 rounded-lg border transition-colors w-full h-8 px-2.5"
      style={{
        backgroundColor: 'var(--bg-chrome)',
        borderColor: hasActiveSearch ? 'var(--accent)' : 'var(--border-strong)',
      }}
    >
      <button
        type="button"
        onClick={onOpenSearch}
        className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer"
        title={`Search & quick actions (${shortcutLabel})`}
      >
        <Search
          className="w-4 h-4 shrink-0"
          style={{ color: hasActiveSearch ? 'var(--accent)' : 'var(--text-muted)' }}
        />
        {hasActiveSearch ? (
          <span className="truncate text-xs sm:text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>
            {activeSearchQuery}
            {searchScopeLabel && (
              <span className="font-normal ml-1.5" style={{ color: 'var(--text-muted)' }}>
                in {searchScopeLabel}
              </span>
            )}
          </span>
        ) : (
          <span className="truncate text-xs" style={{ color: 'var(--text-muted)' }}>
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
              className="p-1 rounded hover:bg-[var(--bg-hover)] cursor-pointer inline-flex items-center gap-1 text-[11px] font-medium"
              style={{ color: 'var(--accent)' }}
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
            className="p-1 rounded hover:bg-[var(--bg-hover)] cursor-pointer"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : (
        <kbd className="hidden md:inline-flex shrink-0 text-[10px] opacity-80">{shortcutLabel}</kbd>
      )}
    </div>
  );

  return (
    <header
      className="border-b shrink-0"
      style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border)' }}
    >
      {/* Primary top bar */}
      <div className="min-h-12 py-1 md:py-0 px-2 sm:px-4 flex items-center justify-between gap-2 lg:gap-3">
        {/* Left: sidebar toggle + stream title */}
        <div className="flex items-center gap-1 sm:gap-2 min-w-0 shrink">
          <button
            type="button"
            onClick={onToggleSidebar}
            title="Toggle sidebar (u)"
            className="touch-icon-btn p-2.5 md:p-1.5 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer shrink-0"
            style={{ color: 'var(--text-secondary)' }}
          >
            <Menu className="w-5 h-5 md:hidden" />
            <PanelLeft className="w-4 h-4 hidden md:block" />
          </button>

          <h1 className="text-sm sm:text-base font-semibold tracking-tight truncate">
            {streamTitle}
          </h1>
          {typeof unreadCount === 'number' && unreadCount > 0 && (
            <span
              className="inline-flex px-1.5 py-0.5 rounded text-[11px] font-semibold tabular-nums shrink-0"
              style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}
            >
              {unreadCount}
            </span>
          )}
        </div>

        {/* Center: Perpetual unified Search & Quick Actions bar (Desktop md+) */}
        <div className="hidden md:flex items-center justify-center flex-1 min-w-0 px-1">
          <div className="w-full max-w-[240px] lg:max-w-[300px] xl:max-w-[340px]">
            {renderDesktopSearchBar()}
          </div>
        </div>

        {/* Right controls */}
        <div className="flex items-center justify-end gap-1 sm:gap-2 shrink-0">
          {/* Mobile Search icon button (< md only) */}
          <button
            type="button"
            onClick={onOpenSearch}
            title="Search & quick actions"
            aria-label="Search"
            className="md:hidden touch-icon-btn p-2.5 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer"
            style={{
              backgroundColor: hasActiveSearch ? 'var(--accent-subtle)' : 'transparent',
              color: hasActiveSearch ? 'var(--accent)' : 'var(--text-secondary)',
            }}
          >
            <Search className="w-5 h-5" />
          </button>
          {/* Desktop Unread / All filter */}
          {!isDashboard && (
            <div
              className="hidden md:flex items-center p-0.5 rounded-md border text-xs"
              style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
            >
              <button
                type="button"
                onClick={() => onChangeFilter('unread')}
                title="Unread only (Shift+1)"
                className="px-2 py-0.5 rounded font-medium cursor-pointer"
                style={{
                  backgroundColor: filterMode === 'unread' ? 'var(--bg-canvas)' : 'transparent',
                  color: filterMode === 'unread' ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                Unread
              </button>
              <button
                type="button"
                onClick={() => onChangeFilter('all')}
                title="All articles (Shift+2)"
                className="px-2 py-0.5 rounded font-medium cursor-pointer"
                style={{
                  backgroundColor: filterMode === 'all' ? 'var(--bg-canvas)' : 'transparent',
                  color: filterMode === 'all' ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                All
              </button>
            </div>
          )}

          {/* Desktop Sort */}
          {!isDashboard && (
            <button
              type="button"
              onClick={onToggleSort}
              title={
                sortOrder === 'newest'
                  ? 'Sorted: Newest first (click for Oldest)'
                  : 'Sorted: Oldest first (click for Newest)'
              }
              className="hidden md:inline-flex p-1.5 rounded hover:bg-[var(--bg-hover)] cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
            >
              {sortOrder === 'newest' ? (
                <ArrowDownWideNarrow className="w-4 h-4" />
              ) : (
                <ArrowUpNarrowWide className="w-4 h-4" />
              )}
            </button>
          )}

          {/* Desktop 5-Layout Switcher */}
          {!isDashboard && (
            <div
              className="hidden md:flex items-center p-0.5 rounded-md border"
              style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
            >
              {VIEW_BUTTONS.map(({ mode, label, Icon }) => {
                const active = viewMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onChangeView(mode)}
                    title={label}
                    className="p-1.5 rounded transition-colors cursor-pointer"
                    style={{
                      backgroundColor: active ? 'var(--bg-canvas)' : 'transparent',
                      color: active ? 'var(--accent)' : 'var(--text-muted)',
                    }}
                  >
                    <Icon className="w-4 h-4" />
                  </button>
                );
              })}
            </div>
          )}

          {/* Per-feed Auto full text toggle */}
          {feedAlwaysExtract !== null && onToggleFeedAlwaysExtract && (
            <button
              type="button"
              onClick={onToggleFeedAlwaysExtract}
              title={
                feedAlwaysExtract
                  ? 'Always load full text for this feed (enabled)'
                  : 'Always load full text for this feed'
              }
              className="touch-icon-btn p-2.5 md:px-2 md:py-1 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--bg-hover)] cursor-pointer"
              style={{
                borderColor: feedAlwaysExtract ? 'var(--accent)' : 'var(--border-strong)',
                backgroundColor: feedAlwaysExtract ? 'var(--accent-subtle)' : 'transparent',
                color: feedAlwaysExtract ? 'var(--accent)' : 'var(--text-secondary)',
              }}
            >
              <FileText className="w-5 h-5 md:w-4 md:h-4" />
              <span className="hidden 2xl:inline">Auto full text</span>
            </button>
          )}

          {/* Refresh */}
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            title="Refresh feeds (r)"
            className="touch-icon-btn p-2.5 md:p-1.5 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-50"
            style={{ color: 'var(--text-secondary)' }}
          >
            <RefreshCw className={`w-5 h-5 md:w-4 md:h-4 ${refreshing ? 'animate-spin' : ''}`} />
          </button>

          {/* Mark all read */}
          {!isDashboard && (
            <button
              type="button"
              onClick={onMarkAllRead}
              title="Mark all as read (Shift+a)"
              className="touch-action-btn px-2.5 py-2 md:py-1 rounded-md border text-xs font-medium inline-flex items-center justify-center gap-1.5 hover:bg-[var(--bg-hover)] cursor-pointer"
              style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
            >
              <CheckCheck className="w-5 h-5 md:w-4 md:h-4" style={{ color: 'var(--accent)' }} />
              <span className="hidden 2xl:inline">Mark all read</span>
            </button>
          )}
        </div>
      </div>

      {/* Mobile active-search indicator chip (only shown while a search filter is active) */}
      {hasActiveSearch && (
        <div
          className="md:hidden px-2.5 pb-2 flex items-center justify-between gap-2"
        >
          <button
            type="button"
            onClick={onOpenSearch}
            className="flex-1 min-w-0 flex items-center gap-1.5 text-left text-xs px-2.5 py-1.5 rounded-lg border cursor-pointer"
            style={{
              backgroundColor: 'var(--accent-subtle)',
              borderColor: 'var(--accent)',
              color: 'var(--text-primary)',
            }}
          >
            <Search className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
            <span className="truncate font-medium">
              {activeSearchQuery}
              {searchScopeLabel && (
                <span className="font-normal ml-1" style={{ color: 'var(--text-muted)' }}>
                  in {searchScopeLabel}
                </span>
              )}
            </span>
          </button>
          {onSaveSearch && (
            <button
              type="button"
              onClick={() => onSaveSearch(activeSearchQuery.trim())}
              title="Save as Smart Stream (Pro)"
              aria-label="Save as Smart Stream"
              className="touch-icon-btn p-2 rounded-lg border cursor-pointer shrink-0"
              style={{
                borderColor: 'var(--border-strong)',
                color: 'var(--accent)',
                backgroundColor: 'var(--bg-canvas)',
              }}
            >
              <BookmarkPlus className="w-[18px] h-[18px]" />
            </button>
          )}
          <button
            type="button"
            onClick={onClearSearch}
            title="Clear search"
            aria-label="Clear search"
            className="touch-icon-btn p-2 rounded-lg border cursor-pointer shrink-0"
            style={{
              borderColor: 'var(--border-strong)',
              color: 'var(--text-muted)',
              backgroundColor: 'var(--bg-canvas)',
            }}
          >
            <X className="w-[18px] h-[18px]" />
          </button>
        </div>
      )}

      {/* Mobile Secondary Controls Strip (Filter, Sort, Views) */}
      {!isDashboard && (
        <div
          className="md:hidden px-2.5 py-2 border-t flex items-center justify-between gap-2"
          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-chrome)' }}
        >
          <div className="flex items-center gap-2">
            <div
              className="flex items-center p-0.5 rounded-lg border text-xs"
              style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border)' }}
            >
              <button
                type="button"
                onClick={() => onChangeFilter('unread')}
                className="min-h-9 px-3 py-1.5 rounded-md font-medium cursor-pointer"
                style={{
                  backgroundColor: filterMode === 'unread' ? 'var(--accent-subtle)' : 'transparent',
                  color: filterMode === 'unread' ? 'var(--accent)' : 'var(--text-muted)',
                }}
              >
                Unread
              </button>
              <button
                type="button"
                onClick={() => onChangeFilter('all')}
                className="min-h-9 px-3 py-1.5 rounded-md font-medium cursor-pointer"
                style={{
                  backgroundColor: filterMode === 'all' ? 'var(--accent-subtle)' : 'transparent',
                  color: filterMode === 'all' ? 'var(--accent)' : 'var(--text-muted)',
                }}
              >
                All
              </button>
            </div>

            <button
              type="button"
              onClick={onToggleSort}
              title={sortOrder === 'newest' ? 'Newest first' : 'Oldest first'}
              className="touch-icon-btn min-w-10 min-h-10 p-2 rounded-lg border cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border)',
                color: 'var(--text-secondary)',
              }}
            >
              {sortOrder === 'newest' ? (
                <ArrowDownWideNarrow className="w-[18px] h-[18px]" />
              ) : (
                <ArrowUpNarrowWide className="w-[18px] h-[18px]" />
              )}
            </button>
          </div>

          <div
            className="flex items-center p-0.5 rounded-lg border"
            style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border)' }}
          >
            {VIEW_BUTTONS.filter((v) => v.mobileVisible).map(({ mode, label, Icon }) => {
              const active = viewMode === mode || (viewMode === 'column' && mode === 'magazine');
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onChangeView(mode)}
                  title={label}
                  className="touch-icon-btn min-w-10 min-h-10 p-2 rounded-md transition-colors cursor-pointer"
                  style={{
                    backgroundColor: active ? 'var(--accent-subtle)' : 'transparent',
                    color: active ? 'var(--accent)' : 'var(--text-muted)',
                  }}
                >
                  <Icon className="w-[18px] h-[18px]" />
                </button>
              );
            })}
          </div>
        </div>
      )}
    </header>
  );
};
