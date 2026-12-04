import React, { useState } from 'react';
import {
  RefreshCw,
  CheckCheck,
  Eye,
  List,
  AlignJustify,
  Columns2,
  LayoutGrid,
  Newspaper,
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  FileText,
  Folder as FolderIcon,
  Mail,
  Copy,
  Check,
  Rss,
} from 'lucide-react';
import type { FeedKind, FilterMode, SortOrder, ViewMode } from '../../shared/types';

export type StreamHeaderIcon =
  | { type: 'folder'; emoji: string | null }
  | { type: 'feed'; iconUrl: string | null; kind?: FeedKind };

interface TopBarProps {
  streamTitle: string;
  streamIcon?: StreamHeaderIcon | null;
  newsletterAddress?: string | null;
  onCopyNewsletterAddress?: () => void;
  unreadCount?: number;
  viewMode: ViewMode;
  filterMode: FilterMode;
  sortOrder: SortOrder;
  refreshing: boolean;
  isDashboard: boolean;
  onChangeView: (view: ViewMode) => void;
  onChangeFilter: (filter: FilterMode) => void;
  onToggleSort: () => void;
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
  streamIcon = null,
  newsletterAddress = null,
  onCopyNewsletterAddress,
  unreadCount,
  viewMode,
  filterMode,
  sortOrder,
  refreshing,
  isDashboard,
  onChangeView,
  onChangeFilter,
  onToggleSort,
  feedAlwaysExtract = null,
  onToggleFeedAlwaysExtract,
  onRefresh,
  onMarkAllRead,
}) => {
  const [showMobileControls, setShowMobileControls] = useState(false);
  const [failedIconUrl, setFailedIconUrl] = useState<string | null>(null);
  const [copiedAddr, setCopiedAddr] = useState(false);

  return (
    <header
      data-ui-region="Stream Header"
      data-ui-group="stream"
      className="border-b shrink-0"
      style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border)' }}
    >
      {/* Stream header (height aligned with Sidebar header) */}
      <div className="h-12 px-3 sm:px-4 flex items-center justify-between gap-2 lg:gap-3">
        {/* Left: stream icon + title + unread count */}
        <div className="flex items-center gap-2 min-w-0 shrink">
          {streamIcon?.type === 'folder' && (
            streamIcon.emoji ? (
              <span
                aria-hidden="true"
                className="text-[17px] sm:text-[18px] leading-none shrink-0"
              >
                {streamIcon.emoji}
              </span>
            ) : (
              <FolderIcon
                aria-hidden="true"
                className="w-[18px] h-[18px] shrink-0"
                style={{ color: 'var(--text-secondary)' }}
              />
            )
          )}
          {streamIcon?.type === 'feed' && (
            streamIcon.kind === 'newsletter' ? (
              <Mail
                aria-hidden="true"
                className="w-[18px] h-[18px] shrink-0"
                style={{ color: 'var(--accent)' }}
              />
            ) : streamIcon.iconUrl && failedIconUrl !== streamIcon.iconUrl ? (
              <img
                src={streamIcon.iconUrl}
                alt=""
                width={18}
                height={18}
                decoding="async"
                className="w-[18px] h-[18px] rounded-sm shrink-0 object-cover"
                onError={() => setFailedIconUrl(streamIcon.iconUrl)}
              />
            ) : (
              <Rss
                aria-hidden="true"
                className="w-[18px] h-[18px] shrink-0"
                style={{ color: 'var(--text-secondary)' }}
              />
            )
          )}
          <h1 className="text-[15px] sm:text-base font-semibold tracking-tight truncate">
            {streamTitle}
          </h1>
          {newsletterAddress && (
            <button
              type="button"
              onClick={() => {
                onCopyNewsletterAddress?.();
                setCopiedAddr(true);
                window.setTimeout(() => setCopiedAddr(false), 1800);
              }}
              title={`Copy newsletter email address: ${newsletterAddress}`}
              className="hidden lg:inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[11px] font-mono max-w-[230px] hover:bg-[var(--bg-hover)] cursor-pointer transition-colors shrink-0"
              style={{
                backgroundColor: copiedAddr ? 'var(--accent-subtle)' : 'var(--bg-chrome)',
                borderColor: copiedAddr ? 'var(--accent)' : 'var(--border)',
                color: copiedAddr ? 'var(--accent)' : 'var(--text-muted)',
              }}
            >
              {copiedAddr ? (
                <Check className="w-3 h-3 shrink-0" />
              ) : (
                <Copy className="w-3 h-3 shrink-0" />
              )}
              <span className="truncate">{copiedAddr ? 'Copied!' : newsletterAddress}</span>
            </button>
          )}
          {typeof unreadCount === 'number' && unreadCount > 0 && (
            <span
              className="inline-flex px-1.5 py-0.5 rounded text-[11px] font-semibold tabular-nums shrink-0"
              style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}
            >
              {unreadCount}
            </span>
          )}
        </div>

        {/* Right controls */}
        <div className="flex items-center justify-end gap-1 sm:gap-2 shrink-0">
          {/* Mobile View/Filter Controls Toggle (< md only) */}
          {!isDashboard && (
            <button
              type="button"
              onClick={() => setShowMobileControls((v) => !v)}
              title={showMobileControls ? 'Hide view & filter options' : 'Show view & filter options'}
              aria-label={showMobileControls ? 'Hide view & filter options' : 'Show view & filter options'}
              aria-expanded={showMobileControls}
              className="md:hidden touch-icon-btn p-2.5 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer transition-colors"
              style={{
                backgroundColor: showMobileControls ? 'var(--accent-subtle)' : 'transparent',
                color: showMobileControls ? 'var(--accent)' : 'var(--text-secondary)',
              }}
            >
              <Eye className="w-5 h-5" />
            </button>
          )}

          {/* Desktop Unread / All filter */}
          {!isDashboard && (
            <div
              data-ui-region="Filter Switcher"
              data-ui-group="control"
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
              data-ui-region="Layout Switcher"
              data-ui-group="control"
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

      {/* Mobile Secondary Controls Strip (Filter, Sort, Views — toggled by Eye icon) */}
      {!isDashboard && showMobileControls && (
        <div
          data-ui-region="Mobile Controls Strip"
          data-ui-group="control"
          className="md:hidden px-2.5 py-2 border-t flex items-center justify-between gap-2 view-transition-enter"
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
