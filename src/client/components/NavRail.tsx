import React, { useEffect, useRef, useState } from 'react';
import {
  Rss,
  LayoutDashboard,
  Inbox,
  Star,
  Bookmark,
  Sliders,
  Plus,
  Settings,
  Shield,
  CreditCard,
  Keyboard,
  LogOut,
  User as UserIcon,
  SwatchBook,
} from 'lucide-react';
import type { SidebarSnapshot, StreamTarget, User } from '../../shared/types';

interface NavRailProps {
  user: User;
  sidebar: SidebarSnapshot;
  activeStream: StreamTarget;
  highlightedSidebarKey: string | null;
  sidebarCollapsed: boolean;
  isSettingsActive?: boolean;
  isProfileActive?: boolean;
  isDesignSystemActive?: boolean;
  isHelpActive?: boolean;
  onSelectStream: (target: StreamTarget) => void;
  onExpandSidebar: () => void;
  onOpenAddFeed: () => void;
  onOpenRules: () => void;
  onOpenPreferences: () => void;
  onOpenProfile: () => void;
  onOpenShortcuts: () => void;
  onOpenPricing: () => void;
  onOpenAdmin: () => void;
  onOpenDesignSystem?: () => void;
  onLogout: () => void;
}

function getUserInitials(user: User): string {
  const source = (user.username || user.email || '?').trim();
  const parts = source.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export const NavRail: React.FC<NavRailProps> = ({
  user,
  sidebar,
  activeStream,
  highlightedSidebarKey,
  sidebarCollapsed,
  isSettingsActive = false,
  isProfileActive = false,
  isDesignSystemActive = false,
  isHelpActive = false,
  onSelectStream,
  onExpandSidebar,
  onOpenAddFeed,
  onOpenRules,
  onOpenPreferences,
  onOpenProfile,
  onOpenShortcuts,
  onOpenPricing,
  onOpenAdmin,
  onOpenDesignSystem,
  onLogout,
}) => {
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const avatarBtnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        menuRef.current?.contains(target) ||
        avatarBtnRef.current?.contains(target)
      ) {
        return;
      }
      setAccountMenuOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAccountMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [accountMenuOpen]);

  const showingStream =
    !isSettingsActive && !isProfileActive && !isDesignSystemActive && !isHelpActive;
  const isDashboardActive = showingStream && activeStream.type === 'dashboard';
  const isFeedsActive =
    showingStream &&
    (activeStream.type === 'all' ||
      activeStream.type === 'folder' ||
      activeStream.type === 'feed' ||
      activeStream.type === 'saved_search' ||
      activeStream.type === 'tag');
  const isStarredActive = showingStream && activeStream.type === 'starred';
  const isReadLaterActive = showingStream && activeStream.type === 'read_later';

  const navItems: Array<{
    id: string;
    label: string;
    title: string;
    active: boolean;
    highlighted: boolean;
    badgeDot?: boolean;
    badgeCount?: number;
    Icon: React.FC<{ className?: string }>;
    onClick: () => void;
  }> = [
    {
      id: 'dashboard',
      label: 'Home',
      title: 'Dashboard (g then d)',
      active: isDashboardActive,
      highlighted: highlightedSidebarKey === 'dashboard',
      Icon: LayoutDashboard,
      onClick: () => onSelectStream({ type: 'dashboard' }),
    },
    {
      id: 'feeds',
      label: 'Feeds',
      title: 'All Articles (g then a)',
      active: isFeedsActive,
      highlighted: highlightedSidebarKey === 'all',
      badgeDot: sidebar.counts.allUnread > 0,
      Icon: Inbox,
      onClick: () => {
        if (sidebarCollapsed) onExpandSidebar();
        onSelectStream({ type: 'all' });
      },
    },
    {
      id: 'starred',
      label: 'Starred',
      title: 'Starred (g then s)',
      active: isStarredActive,
      highlighted: highlightedSidebarKey === 'starred',
      badgeCount: sidebar.counts.starred,
      Icon: Star,
      onClick: () => onSelectStream({ type: 'starred' }),
    },
    {
      id: 'read_later',
      label: 'Later',
      title: 'Read Later (g then l)',
      active: isReadLaterActive,
      highlighted: highlightedSidebarKey === 'read_later',
      badgeCount: sidebar.counts.readLater,
      Icon: Bookmark,
      onClick: () => onSelectStream({ type: 'read_later' }),
    },
    {
      id: 'rules',
      label: 'Rules',
      title: 'Rules & mute filters',
      active: false,
      highlighted: false,
      Icon: Sliders,
      onClick: onOpenRules,
    },
    ...(import.meta.env.DEV && onOpenDesignSystem
      ? [
          {
            id: 'design_system',
            label: 'Design',
            title: 'Design System (dev only)',
            active: isDesignSystemActive,
            highlighted: false,
            Icon: SwatchBook,
            onClick: onOpenDesignSystem,
          },
        ]
      : []),
  ];

  const initials = getUserInitials(user);
  const isMac =
    typeof navigator !== 'undefined' &&
    /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);
  const settingsShortcut = isMac ? '⌘,' : 'Ctrl+,';

  return (
    <nav
      data-ui-region="Nav Rail"
      data-ui-group="shell"
      aria-label="Primary navigation"
      className="w-[68px] shrink-0 h-full flex flex-col items-center pt-1 pb-2.5 select-none"
      style={{
        backgroundColor: 'transparent',
        color: 'var(--shell-rail-text)',
      }}
    >
      {/* Brand mark at top of rail (Slack workspace emblem position) */}
      <button
        type="button"
        onClick={() => onSelectStream({ type: 'dashboard' })}
        title="Wellspring Reader"
        aria-label="Wellspring Reader"
        className="w-9 h-9 rounded-[10px] flex items-center justify-center cursor-pointer transition-transform active:scale-95 shrink-0 mb-3"
        style={{
          backgroundColor: 'var(--shell-brand-bg)',
          color: 'var(--shell-brand-text)',
        }}
      >
        <Rss className="w-[18px] h-[18px]" />
      </button>

      {/* Primary rail buttons */}
      <div className="flex flex-col items-center gap-1.5 w-full px-1.5 overflow-y-auto no-scrollbar">
        {navItems.map(({ id, label, title, active, highlighted, badgeDot, badgeCount, Icon, onClick }) => (
          <button
            key={id}
            type="button"
            data-active={active ? 'true' : 'false'}
            aria-current={active ? 'page' : undefined}
            title={title}
            onClick={onClick}
            className="shell-rail-btn w-full py-1 rounded-md flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors"
            style={{
              color: active ? 'var(--shell-rail-text)' : 'var(--shell-rail-muted)',
              outline: highlighted ? '2px solid var(--shell-notif-bg)' : 'none',
              outlineOffset: '-2px',
            }}
          >
            <span className="shell-rail-icon-box relative w-9 h-9 rounded-[8px] flex items-center justify-center transition-colors">
              <Icon className="w-[19px] h-[19px]" />
              {badgeDot && (
                <span
                  aria-hidden="true"
                  className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full"
                  style={{
                    backgroundColor: 'var(--shell-notif-bg)',
                    boxShadow: '0 0 0 2px var(--shell-frame-bg)',
                  }}
                />
              )}
              {typeof badgeCount === 'number' && badgeCount > 0 && (
                <span
                  className="absolute top-0.5 right-0.5 min-w-[15px] h-[15px] px-1 rounded-full text-[9px] font-semibold tabular-nums leading-[15px] text-center"
                  style={{
                    backgroundColor: 'var(--shell-notif-bg)',
                    color: 'var(--shell-notif-text)',
                    boxShadow: '0 0 0 1.5px var(--shell-frame-bg)',
                  }}
                >
                  {badgeCount > 99 ? '99+' : badgeCount}
                </span>
              )}
            </span>
            <span
              className={`text-[11px] leading-tight tracking-[0.01em] truncate max-w-full ${
                active ? 'font-semibold' : 'font-medium'
              }`}
            >
              {label}
            </span>
          </button>
        ))}
      </div>

      {/* Bottom quick-create, preferences, and user avatar */}
      <div className="mt-auto pt-2 flex flex-col items-center gap-2 w-full">
        <button
          type="button"
          onClick={onOpenAddFeed}
          title="Add feed or import OPML (a)"
          aria-label="Add feed"
          className="w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-colors hover:bg-[var(--shell-rail-active)]"
          style={{
            backgroundColor: 'var(--shell-rail-hover)',
            color: 'var(--shell-rail-text)',
          }}
        >
          <Plus className="w-[18px] h-[18px]" />
        </button>

        <button
          type="button"
          onClick={onOpenPreferences}
          title={`Settings (${settingsShortcut})`}
          aria-label="Settings"
          aria-current={isSettingsActive ? 'page' : undefined}
          className="w-9 h-9 rounded-[8px] flex items-center justify-center cursor-pointer transition-colors hover:bg-[var(--shell-rail-hover)]"
          style={{
            backgroundColor: isSettingsActive ? 'var(--shell-rail-active)' : 'transparent',
            color: isSettingsActive ? 'var(--shell-rail-text)' : 'var(--shell-rail-muted)',
          }}
        >
          <Settings className="w-[18px] h-[18px]" />
        </button>

        <button
          ref={avatarBtnRef}
          type="button"
          onClick={() => setAccountMenuOpen((v) => !v)}
          title={`${user.username} (${user.plan})`}
          aria-label="Account menu"
          aria-expanded={accountMenuOpen}
          aria-haspopup="menu"
          className="relative w-9 h-9 rounded-[9px] flex items-center justify-center text-xs font-semibold cursor-pointer transition-all hover:brightness-110"
          style={{
            backgroundColor: 'var(--shell-rail-active)',
            color: 'var(--shell-rail-text)',
            border:
              accountMenuOpen || isProfileActive
                ? '1.5px solid var(--shell-notif-bg)'
                : '1px solid var(--shell-rail-border)',
          }}
        >
          {initials}
        </button>
      </div>

      {/* Fixed-position account menu popover (never clipped by overflow-hidden) */}
      {accountMenuOpen && (
        <div
          ref={menuRef}
          role="menu"
          data-ui-region="Account Menu"
          data-ui-group="overlay"
          className="fixed left-[74px] bottom-2.5 z-50 w-60 rounded-lg border py-1.5 shadow-xl modal-panel-enter"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-primary)',
          }}
        >
          <div
            className="px-3 py-2 border-b flex items-center justify-between gap-2"
            style={{ borderColor: 'var(--border)' }}
          >
            <div className="min-w-0">
              <div className="text-sm font-semibold truncate">{user.username}</div>
              <div className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>
                {user.email}
              </div>
            </div>
            <span
              className="px-1.5 py-0.5 rounded text-[11px] font-semibold capitalize shrink-0"
              style={{
                backgroundColor: 'var(--accent-subtle)',
                color: 'var(--accent)',
              }}
            >
              {user.plan}
            </span>
          </div>

          <div className="py-1">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setAccountMenuOpen(false);
                onOpenProfile();
              }}
              className="w-full px-3 py-2 text-left text-xs font-medium flex items-center gap-2.5 hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <UserIcon className="w-4 h-4" style={{ color: 'var(--text-muted)' }} />
              <span>{user.handle ? `Public Profile (@${user.handle})` : 'Set up Public Profile'}</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setAccountMenuOpen(false);
                onOpenPreferences();
              }}
              className="w-full px-3 py-2 text-left text-xs font-medium flex items-center justify-between gap-2.5 hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <span className="flex items-center gap-2.5">
                <Settings className="w-4 h-4" style={{ color: 'var(--text-muted)' }} />
                <span>Settings</span>
              </span>
              <kbd className="hidden md:inline-flex text-[10px] opacity-80">{settingsShortcut}</kbd>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setAccountMenuOpen(false);
                onOpenPricing();
              }}
              className="w-full px-3 py-2 text-left text-xs font-medium flex items-center gap-2.5 hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <CreditCard className="w-4 h-4" style={{ color: 'var(--text-muted)' }} />
              <span>Plans & Pricing</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setAccountMenuOpen(false);
                onOpenShortcuts();
              }}
              className="w-full px-3 py-2 text-left text-xs font-medium flex items-center gap-2.5 hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <Keyboard className="w-4 h-4" style={{ color: 'var(--text-muted)' }} />
              <span>Keyboard shortcuts</span>
            </button>

            {user.isAdmin && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setAccountMenuOpen(false);
                  onOpenAdmin();
                }}
                className="w-full px-3 py-2 text-left text-xs font-medium flex items-center gap-2.5 hover:bg-[var(--bg-hover)] cursor-pointer"
                style={{ color: 'var(--accent)' }}
              >
                <Shield className="w-4 h-4" />
                <span>Admin dashboard</span>
              </button>
            )}
          </div>

          <div className="pt-1 border-t" style={{ borderColor: 'var(--border)' }}>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setAccountMenuOpen(false);
                onLogout();
              }}
              className="w-full px-3 py-2 text-left text-xs font-medium flex items-center gap-2.5 hover:bg-[var(--bg-hover)] cursor-pointer"
              style={{ color: 'var(--danger)' }}
            >
              <LogOut className="w-4 h-4" />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      )}
    </nav>
  );
};
