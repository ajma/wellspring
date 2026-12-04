import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlignJustify,
  ArrowLeft,
  Bell,
  Bookmark,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Columns2,
  Copy,
  ExternalLink,
  FileText,
  Folder as FolderIcon,
  FolderOpen,
  Inbox,
  Keyboard,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  List,
  Loader2,
  Moon,
  Newspaper,
  Palette,
  PanelLeft,
  Play,
  Plus,
  RefreshCw,
  Rss,
  Search,
  Settings,
  Sliders,
  Sparkles,
  Star,
  Sun,
  SwatchBook,
  Tag as TagIcon,
  Trash2,
  Type,
  WifiOff,
  X,
} from 'lucide-react';
import type { UserPreferences } from '../../shared/types';
import { SHELL_THEME_PRESETS, type ShellThemePreset } from '../../shared/shell-themes';
import {
  buildDesignSystemUrl,
  parseDesignSystemTab,
  type DesignSystemTab,
} from '../utils/router';

interface DesignSystemPageProps {
  preferences: UserPreferences;
  sidebarCollapsed: boolean;
  onUpdatePreferences: (patch: Partial<UserPreferences>) => void;
  onBackToReader: () => void;
  onToast: (message: string) => void;
}

const NAV_SECTIONS: Array<{
  id: DesignSystemTab;
  sectionNum: string;
  label: string;
  description: string;
  Icon: React.FC<{ className?: string; style?: React.CSSProperties }>;
}> = [
  {
    id: 'tokens',
    sectionNum: '§2',
    label: 'Colors & Tokens',
    description: 'Four Tone Tiers, semantic CSS variables, and 3-color Shell Themes',
    Icon: Palette,
  },
  {
    id: 'typography',
    sectionNum: '§3',
    label: 'Typography & Prose',
    description: 'Inter, Newsreader, JetBrains Mono, type scale, and .article-prose',
    Icon: Type,
  },
  {
    id: 'icons',
    sectionNum: '§4',
    label: 'Icons & Density',
    description: '1.6px optical stroke rules, folder emojis, favicons, radii, and touch targets',
    Icon: Sparkles,
  },
  {
    id: 'controls',
    sectionNum: '§5',
    label: 'Controls & Inputs',
    description: 'Buttons, Segmented Controls, form inputs, and desktop Keycaps',
    Icon: Sliders,
  },
  {
    id: 'components',
    sectionNum: '§6',
    label: 'Components',
    description: 'Unread Badges, Stream rows, Sidebar tree, Status Banners, and Empty States',
    Icon: Layers,
  },
  {
    id: 'layout',
    sectionNum: '§7',
    label: 'Shell, Layout & Motion',
    description: 'Two-Tier App Shell anatomy, Dual-Mode UX, motion curve, and cascade rules',
    Icon: PanelLeft,
  },
];

interface TokenSpec {
  name: string;
  role: string;
}

const TOKEN_GROUPS: Array<{ title: string; subtitle: string; tokens: TokenSpec[] }> = [
  {
    title: 'Canvas & Surfaces',
    subtitle: 'Reading area, chrome strips, cards, and row elevation states',
    tokens: [
      { name: '--bg-canvas', role: 'Primary reading & settings background' },
      { name: '--bg-chrome', role: 'Muted toolbar & card header surface' },
      { name: '--bg-surface', role: 'Elevated cards, modals, and popovers' },
      { name: '--bg-hover', role: 'Interactive row and button hover fill' },
      { name: '--bg-selected', role: 'Selected article / active list highlight' },
      { name: '--bg-active-row', role: 'Focused row background in Stream Views' },
    ],
  },
  {
    title: 'Text & Borders',
    subtitle: 'Content hierarchy and structural dividers',
    tokens: [
      { name: '--text-primary', role: 'Headings, unread titles, primary labels' },
      { name: '--text-secondary', role: 'Body copy, secondary actions, excerpts' },
      { name: '--text-muted', role: 'Metadata, timestamps, subtle icons' },
      { name: '--text-read', role: 'Read article titles in stream lists' },
      { name: '--border', role: 'Default hairline borders and row dividers' },
      { name: '--border-strong', role: 'Input outlines, popover & modal borders' },
    ],
  },
  {
    title: 'Semantic & Accent',
    subtitle: 'Driven by the active Shell Theme Selected Items color',
    tokens: [
      { name: '--accent', role: 'Primary CTA, active indicators, links' },
      { name: '--accent-hover', role: 'Primary CTA hover state' },
      { name: '--accent-subtle', role: 'Unread count pills & tinted selections' },
      { name: '--star', role: 'Starred article indicator' },
      { name: '--danger', role: 'Destructive actions and error states' },
      { name: '--kbd-bg', role: 'Keycap background surface' },
      { name: '--kbd-border', role: 'Keycap hairline + 2px bottom border' },
    ],
  },
  {
    title: 'Two-Tier Shell Tokens',
    subtitle: 'Computed dynamically by computeShellThemeVars()',
    tokens: [
      { name: '--shell-frame-bg', role: 'Outer Top Bar & Nav Rail backdrop' },
      { name: '--shell-sidebar-bg', role: 'Sidebar base tint behind overlay' },
      { name: '--shell-sidebar-selected-bg', role: 'Selected Sidebar row fill' },
      { name: '--shell-sidebar-selected-text', role: 'Contrast-checked selected row text' },
      { name: '--shell-notif-bg', role: 'Notification badge & unread pill fill' },
      { name: '--shell-brand-bg', role: 'Nav Rail brand emblem fill' },
    ],
  },
];

const CORE_ICONS: Array<{ name: string; usage: string; Icon: React.FC<{ className?: string }> }> = [
  { name: 'Rss', usage: 'Brand & fallback feed', Icon: Rss },
  { name: 'LayoutDashboard', usage: 'Dashboard / Home', Icon: LayoutDashboard },
  { name: 'Inbox', usage: 'All Articles stream', Icon: Inbox },
  { name: 'Star', usage: 'Starred items', Icon: Star },
  { name: 'Bookmark', usage: 'Read Later queue', Icon: Bookmark },
  { name: 'Folder', usage: 'Default folder icon', Icon: FolderIcon },
  { name: 'FolderOpen', usage: 'Expanded folder', Icon: FolderOpen },
  { name: 'Tag', usage: 'Article tags', Icon: TagIcon },
  { name: 'Sliders', usage: 'Rules & mute filters', Icon: Sliders },
  { name: 'Settings', usage: 'Settings rail icon', Icon: Settings },
  { name: 'SwatchBook', usage: 'Design System (dev)', Icon: SwatchBook },
  { name: 'Search', usage: 'Command Palette / filter', Icon: Search },
  { name: 'RefreshCw', usage: 'Refresh feeds', Icon: RefreshCw },
  { name: 'CheckCheck', usage: 'Mark all read', Icon: CheckCheck },
  { name: 'CheckCircle2', usage: 'Read / unread toggle', Icon: CheckCircle2 },
  { name: 'FileText', usage: 'Full-text extractor', Icon: FileText },
  { name: 'List', usage: 'List view (1)', Icon: List },
  { name: 'AlignJustify', usage: 'Expanded view (2)', Icon: AlignJustify },
  { name: 'Columns2', usage: 'Column view (3)', Icon: Columns2 },
  { name: 'LayoutGrid', usage: 'Card view (4)', Icon: LayoutGrid },
  { name: 'Newspaper', usage: 'Magazine view (5)', Icon: Newspaper },
  { name: 'Plus', usage: 'Add feed / create', Icon: Plus },
  { name: 'Trash2', usage: 'Delete / unsubscribe', Icon: Trash2 },
  { name: 'ExternalLink', usage: 'Open original URL', Icon: ExternalLink },
];

const SectionCard: React.FC<{
  title: string;
  description?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}> = ({ title, description, action, children }) => (
  <section
    className="rounded-xl border overflow-hidden"
    style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
  >
    <div
      className="px-4 py-3 border-b flex items-center justify-between gap-3"
      style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
    >
      <div className="min-w-0">
        <h2 className="text-sm font-semibold tracking-tight">{title}</h2>
        {description && (
          <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
            {description}
          </p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
    <div className="p-4">{children}</div>
  </section>
);

export const DesignSystemPage: React.FC<DesignSystemPageProps> = ({
  preferences,
  sidebarCollapsed,
  onUpdatePreferences,
  onBackToReader,
  onToast,
}) => {
  const [activeTab, setActiveTab] = useState<DesignSystemTab>(() =>
    parseDesignSystemTab(window.location.pathname)
  );
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const [computedTokens, setComputedTokens] = useState<Record<string, string>>({});

  // Interactive specimen states
  const [proseFont, setProseFont] = useState<'sans' | 'serif' | 'mono'>('sans');
  const [sampleFilter, setSampleFilter] = useState<'unread' | 'all'>('unread');
  const [sampleView, setSampleView] = useState<'list' | 'expanded' | 'column' | 'card' | 'magazine'>('list');
  const [sampleSearch, setSampleSearch] = useState('');
  const [sampleSelect, setSampleSelect] = useState('twilight');
  const [sampleToggle, setSampleToggle] = useState(true);
  const [sampleChecked, setSampleChecked] = useState(true);
  const [sampleSlider, setSampleSlider] = useState(16);
  const [sampleStarred, setSampleStarred] = useState(true);
  const [sampleReadLater, setSampleReadLater] = useState(false);
  const [sampleRowRead, setSampleRowRead] = useState(false);
  const [sampleExpandedRow, setSampleExpandedRow] = useState(true);
  const [sampleFolderOpen, setSampleFolderOpen] = useState(true);
  const [motionReplayKey, setMotionReplayKey] = useState(0);
  const [motionAccordionOpen, setMotionAccordionOpen] = useState(true);

  const isDark = preferences.theme === 'dark';

  const selectTab = useCallback((next: DesignSystemTab) => {
    setActiveTab(next);
    const nextUrl = buildDesignSystemUrl(next);
    if (window.location.pathname !== nextUrl) {
      window.history.pushState(null, '', nextUrl);
    }
  }, []);

  // Sync tab with browser back/forward
  useEffect(() => {
    const onPopState = () => {
      setActiveTab(parseDesignSystemTab(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Read live computed CSS variables whenever theme or shell theme changes
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      const style = getComputedStyle(document.documentElement);
      const next: Record<string, string> = {};
      for (const group of TOKEN_GROUPS) {
        for (const t of group.tokens) {
          next[t.name] = style.getPropertyValue(t.name).trim();
        }
      }
      setComputedTokens(next);
    });
    return () => cancelAnimationFrame(raf);
  }, [preferences.theme, preferences.shellTheme]);

  // Escape closes Design System back to reader
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (e.key === 'Escape' && !isEditable) {
        onBackToReader();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onBackToReader]);

  const copyToken = (tokenName: string) => {
    const value = `var(${tokenName})`;
    void navigator.clipboard?.writeText(value);
    setCopiedToken(tokenName);
    onToast(`Copied ${value}`);
    window.setTimeout(() => {
      setCopiedToken((prev) => (prev === tokenName ? null : prev));
    }, 1500);
  };

  const applyShellPreset = (preset: ShellThemePreset) => {
    onUpdatePreferences({
      shellTheme: {
        presetId: preset.presetId,
        systemNav: preset.systemNav,
        selectedItem: preset.selectedItem,
        notifications: preset.notifications,
        windowGradient: preset.windowGradient,
        darkerSidebar: preset.darkerSidebar,
      },
    });
  };

  const toggleGlossaryOverlay = () => {
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'G', code: 'KeyG', altKey: true, shiftKey: true, bubbles: true })
    );
  };

  const currentSection = useMemo(
    () => NAV_SECTIONS.find((s) => s.id === activeTab) ?? NAV_SECTIONS[0],
    [activeTab]
  );

  const proseFontFamily =
    proseFont === 'serif'
      ? "'Newsreader', Georgia, 'Times New Roman', serif"
      : proseFont === 'mono'
        ? "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace"
        : "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";

  return (
    <div
      className="flex-1 flex min-w-0 h-full overflow-hidden"
      style={{ backgroundColor: 'transparent', color: 'var(--text-primary)' }}
    >
      {/* Desktop translucent Design System Sidebar with smooth slide-collapse motion */}
      <div
        className="hidden md:block sidebar-collapse-shell"
        data-collapsed={sidebarCollapsed ? 'true' : 'false'}
        aria-hidden={sidebarCollapsed || undefined}
        inert={sidebarCollapsed || undefined}
      >
        <div className="sidebar-collapse-inner">
          <aside
            data-ui-region="Sidebar"
            data-ui-group="shell"
            className="shell-sidebar flex w-64 shrink-0 h-full flex-col border-r select-none"
            style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
          >
            <div
              data-ui-region="Sidebar Header"
              data-ui-group="sidebar"
              className="h-12 px-3.5 flex items-center justify-between gap-2 border-b shrink-0"
              style={{ borderColor: 'var(--border)' }}
            >
              <div className="flex items-center gap-2 min-w-0">
                <SwatchBook className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
                <span className="font-semibold text-[15px] tracking-tight truncate">
                  Design System
                </span>
              </div>
              <span
                className="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide shrink-0"
                style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}
              >
                DEV
              </span>
            </div>

            <nav
              aria-label="Design System sections"
              className="flex-1 overflow-y-auto px-2 py-2.5 space-y-0.5"
            >
              {NAV_SECTIONS.map(({ id, label, Icon }) => {
                const active = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => selectTab(id)}
                    className="w-full px-2.5 py-2 rounded-md text-left text-[13px] font-medium flex items-center gap-2.5 cursor-pointer transition-colors hover:bg-[var(--bg-hover)]"
                    style={{
                      backgroundColor: active ? 'var(--bg-selected)' : 'transparent',
                      color: active ? 'var(--shell-sidebar-selected-text)' : 'var(--text-primary)',
                    }}
                  >
                    <Icon
                      className="w-4 h-4 shrink-0"
                      style={{
                        color: active ? 'var(--shell-sidebar-selected-text)' : 'var(--text-muted)',
                      }}
                    />
                    <span className="truncate">{label}</span>
                  </button>
                );
              })}
            </nav>

            <div
              className="border-t px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs shrink-0"
              style={{ borderColor: 'var(--border)' }}
            >
              <span className="truncate font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                DESIGN.md
              </span>
              <button
                type="button"
                onClick={toggleGlossaryOverlay}
                title="Toggle live Glossary Overlay (Alt+Shift+G)"
                className="px-2 py-0.5 rounded text-[11px] font-medium hover:bg-[var(--bg-hover)] cursor-pointer transition-colors"
                style={{ color: 'var(--text-secondary)' }}
              >
                Inspector
              </button>
            </div>
          </aside>
        </div>
      </div>

      {/* Main Area: aligned h-12 Stream Header + scrollable workbench canvas */}
      <div
        className="flex-1 flex flex-col min-w-0 h-full overflow-hidden"
        style={{ backgroundColor: 'var(--bg-canvas)' }}
      >
        <header
          data-ui-region="Stream Header"
          data-ui-group="stream"
          className="border-b shrink-0"
          style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border)' }}
        >
          <div className="h-12 px-3 sm:px-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={onBackToReader}
                title="Back to reader (Esc)"
                className="md:hidden touch-icon-btn p-2 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer shrink-0"
                style={{ color: 'var(--text-secondary)' }}
                aria-label="Back to reader"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <SwatchBook
                aria-hidden="true"
                className="w-[18px] h-[18px] shrink-0"
                style={{ color: 'var(--accent)' }}
              />
              <h1 className="text-[15px] sm:text-base font-semibold tracking-tight truncate">
                {currentSection.label}
              </h1>
              <span
                className="hidden sm:inline-flex px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold shrink-0"
                style={{ backgroundColor: 'var(--bg-chrome)', color: 'var(--text-muted)' }}
              >
                DESIGN.md {currentSection.sectionNum}
              </span>
              <span
                className="hidden lg:inline text-xs truncate"
                style={{ color: 'var(--text-muted)' }}
              >
                · {currentSection.description}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onUpdatePreferences({ theme: isDark ? 'light' : 'dark' })}
                title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                aria-label={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                className="touch-action-btn inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-medium hover:bg-[var(--bg-hover)] cursor-pointer transition-colors"
                style={{ borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }}
              >
                {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline">{isDark ? 'Light' : 'Dark'}</span>
              </button>
            </div>
          </div>

          {/* Mobile horizontal section switcher (< md only) */}
          <div
            className="md:hidden flex items-center gap-1.5 px-3 py-2 border-t overflow-x-auto no-scrollbar"
            style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
          >
            {NAV_SECTIONS.map(({ id, label, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => selectTab(id)}
                  className="touch-action-btn px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--accent-subtle)' : 'transparent',
                    color: active ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </header>

        {/* Scrollable Design System canvas */}
        <main
          data-ui-region="Reading Canvas"
          data-ui-group="stream"
          className="flex-1 min-h-0 overflow-y-auto"
        >
          <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
            {/* ── TOKENS & COLORS (§2) ───────────────────────────────── */}
            {activeTab === 'tokens' && (
              <>
                <SectionCard
                  title="Four Tone Tiers (§1 & §2)"
                  description="Structural elevation hierarchy separating Chrome from Canvas without heavy borders or shadows."
                >
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {[
                      {
                        tier: '1 · Outer Frame',
                        detail: 'Top Bar & Nav Rail',
                        bg: 'var(--shell-frame-bg)',
                        fg: 'var(--shell-rail-text)',
                        border: 'var(--shell-workspace-border)',
                      },
                      {
                        tier: '2 · Sidebar Surface',
                        detail: 'Translucent .shell-sidebar',
                        bg: 'var(--shell-sidebar-bg)',
                        fg: 'var(--shell-sidebar-text-primary)',
                        border: 'var(--shell-sidebar-border-strong)',
                      },
                      {
                        tier: '3 · Canvas',
                        detail: 'Reading & Settings Canvas',
                        bg: 'var(--bg-canvas)',
                        fg: 'var(--text-primary)',
                        border: 'var(--border-strong)',
                      },
                      {
                        tier: '4 · Elevated Surface',
                        detail: 'Cards, Popovers, Dialogs',
                        bg: 'var(--bg-surface)',
                        fg: 'var(--text-primary)',
                        border: 'var(--border-strong)',
                      },
                    ].map((t) => (
                      <div
                        key={t.tier}
                        className="p-3 rounded-lg border space-y-1"
                        style={{
                          backgroundColor: t.bg,
                          color: t.fg,
                          borderColor: t.border,
                        }}
                      >
                        <div className="text-xs font-semibold">{t.tier}</div>
                        <div className="text-[11px] opacity-80">{t.detail}</div>
                      </div>
                    ))}
                  </div>
                </SectionCard>

                <SectionCard
                  title="Active Shell Theme Preview (§2.4)"
                  description="3-color model (System navigation, Selected items → --accent, Notifications). Twilight is default; all presets enable Window gradient."
                >
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {SHELL_THEME_PRESETS.map((preset) => {
                      const active = preferences.shellTheme.presetId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => applyShellPreset(preset)}
                          className="p-2.5 rounded-lg border text-left transition-all cursor-pointer hover:bg-[var(--bg-hover)]"
                          style={{
                            borderColor: active ? 'var(--accent)' : 'var(--border)',
                            backgroundColor: active ? 'var(--accent-subtle)' : 'var(--bg-canvas)',
                          }}
                        >
                          <div className="flex items-center gap-1.5 mb-2">
                            <span
                              className="w-4 h-4 rounded-full border border-black/15"
                              style={{ backgroundColor: preset.systemNav }}
                              title="System navigation"
                            />
                            <span
                              className="w-4 h-4 rounded-full border border-black/15"
                              style={{ backgroundColor: preset.selectedItem }}
                              title="Selected items"
                            />
                            <span
                              className="w-4 h-4 rounded-full border border-black/15"
                              style={{ backgroundColor: preset.notifications }}
                              title="Notifications"
                            />
                          </div>
                          <div className="text-xs font-medium truncate">{preset.name}</div>
                        </button>
                      );
                    })}
                  </div>
                </SectionCard>

                {TOKEN_GROUPS.map((group) => (
                  <SectionCard
                    key={group.title}
                    title={group.title}
                    description={`${group.subtitle} — click any swatch to copy var(--token).`}
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {group.tokens.map((token) => {
                        const liveVal = computedTokens[token.name] || '—';
                        const isCopied = copiedToken === token.name;
                        return (
                          <button
                            key={token.name}
                            type="button"
                            onClick={() => copyToken(token.name)}
                            className="group p-2.5 rounded-lg border text-left flex items-start gap-3 transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                            style={{
                              backgroundColor: 'var(--bg-canvas)',
                              borderColor: 'var(--border)',
                            }}
                          >
                            <span
                              className="w-9 h-9 rounded-md border shrink-0 shadow-xs"
                              style={{
                                backgroundColor: `var(${token.name})`,
                                borderColor: 'var(--border-strong)',
                              }}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-1">
                                <code className="text-[11px] font-mono font-semibold truncate">
                                  {token.name}
                                </code>
                                {isCopied ? (
                                  <Check className="w-3 h-3 shrink-0" style={{ color: 'var(--accent)' }} />
                                ) : (
                                  <Copy
                                    className="w-3 h-3 shrink-0 opacity-0 group-hover:opacity-70 transition-opacity"
                                    style={{ color: 'var(--text-muted)' }}
                                  />
                                )}
                              </div>
                              <div
                                className="text-[11px] font-mono truncate mt-0.5"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                {liveVal}
                              </div>
                              <div
                                className="text-[11px] leading-snug mt-1"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                {token.role}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </SectionCard>
                ))}
              </>
            )}

            {/* ── TYPOGRAPHY & PROSE (§3) ────────────────────────────── */}
            {activeTab === 'typography' && (
              <>
                <SectionCard
                  title="Typeface Stack (§3)"
                  description="Loaded in index.html and declared in src/client/index.css"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {[
                      {
                        name: 'Inter',
                        role: 'UI Sans · 400 / 500 / 600 / 700',
                        family: "'Inter', -apple-system, BlinkMacSystemFont, sans-serif",
                        sample: 'Calm, keyboard-first RSS',
                      },
                      {
                        name: 'Newsreader',
                        role: 'Reading Serif · .font-serif-reader',
                        family: "'Newsreader', Georgia, 'Times New Roman', serif",
                        sample: 'Long-form reading rhythm',
                      },
                      {
                        name: 'JetBrains Mono',
                        role: 'Keycaps, Code & Tokens · 400 / 500',
                        family: "'JetBrains Mono', ui-monospace, monospace",
                        sample: 'var(--accent) · 1,083',
                      },
                    ].map((font) => (
                      <div
                        key={font.name}
                        className="p-3 rounded-lg border space-y-1.5"
                        style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border)' }}
                      >
                        <div className="text-xs font-semibold">{font.name}</div>
                        <div className="text-lg leading-snug" style={{ fontFamily: font.family }}>
                          {font.sample}
                        </div>
                        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {font.role}
                        </div>
                      </div>
                    ))}
                  </div>
                </SectionCard>

                <SectionCard
                  title="UI Type Scale (§3.1)"
                  description="Consistent type roles across Shell, Stream Header, Sidebar, and dense list layouts"
                >
                  <div className="divide-y" style={{ borderColor: 'var(--border)' }}>
                    {[
                      {
                        role: 'Article Modal Title',
                        spec: '24px / 600 / -0.02em',
                        node: (
                          <div className="text-2xl font-semibold tracking-tight">
                            Designing Calm, Fast RSS Interfaces
                          </div>
                        ),
                      },
                      {
                        role: 'Stream Header (h1)',
                        spec: '16px / 600 / -0.015em',
                        node: (
                          <div className="text-base font-semibold tracking-tight">
                            Tech & Engineering
                          </div>
                        ),
                      },
                      {
                        role: 'Card / Section Title',
                        spec: '14px / 600',
                        node: <div className="text-sm font-semibold">Reading & Display</div>,
                      },
                      {
                        role: 'Sidebar & Row Label',
                        spec: '13px / 500',
                        node: (
                          <div className="text-[13px] font-medium">
                            Cloudflare Blog · Ars Technica · Lobsters
                          </div>
                        ),
                      },
                      {
                        role: 'Compact UI & Controls',
                        spec: '12px / 500',
                        node: (
                          <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                            Filter feeds by title or URL · Auto full text · Mark all read
                          </div>
                        ),
                      },
                      {
                        role: 'Metadata & Tabular Counts',
                        spec: '11px / 600 / tabular-nums',
                        node: (
                          <div className="flex items-center gap-3 text-[11px] font-semibold tabular-nums" style={{ color: 'var(--text-muted)' }}>
                            <span>1,083 unread</span>
                            <span>·</span>
                            <span>12m ago</span>
                            <span>·</span>
                            <span>98 / 150 feeds</span>
                          </div>
                        ),
                      },
                      {
                        role: 'Monospace / Token',
                        spec: '12px / ui-monospace',
                        node: (
                          <code
                            className="text-xs font-mono px-1.5 py-0.5 rounded"
                            style={{ backgroundColor: 'var(--bg-chrome)' }}
                          >
                            POST /api/articles/mark-all-read
                          </code>
                        ),
                      },
                    ].map((row) => (
                      <div
                        key={row.role}
                        className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-baseline justify-between gap-2"
                        style={{ borderColor: 'var(--border)' }}
                      >
                        <div className="min-w-0 flex-1">{row.node}</div>
                        <div className="text-[11px] shrink-0 sm:text-right" style={{ color: 'var(--text-muted)' }}>
                          <div className="font-medium">{row.role}</div>
                          <div className="font-mono">{row.spec}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </SectionCard>

                <SectionCard
                  title="Article Reading Prose (.article-prose)"
                  description="Typography and media bounds used inside Expanded View, Column View, and Article Modal"
                  action={
                    <div
                      className="inline-flex items-center p-0.5 rounded-md border text-xs"
                      style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border)' }}
                    >
                      {(['sans', 'serif', 'mono'] as const).map((f) => (
                        <button
                          key={f}
                          type="button"
                          onClick={() => setProseFont(f)}
                          className="px-2 py-0.5 rounded capitalize cursor-pointer transition-colors"
                          style={{
                            backgroundColor: proseFont === f ? 'var(--accent-subtle)' : 'transparent',
                            color: proseFont === f ? 'var(--accent)' : 'var(--text-secondary)',
                          }}
                        >
                          {f}
                        </button>
                      ))}
                    </div>
                  }
                >
                  <article
                    className={`article-prose max-w-[66ch] ${proseFont === 'serif' ? 'font-serif-reader' : ''}`}
                    style={{ fontFamily: proseFontFamily, fontSize: `${sampleSlider}px` }}
                  >
                    <h2>Readable, distraction-free long-form prose</h2>
                    <p>
                      Wellspring Reader prioritizes comfortable reading rhythm across{' '}
                      <a href="#typography" onClick={(e) => e.preventDefault()}>
                        desktop and mobile surfaces
                      </a>
                      . Links inherit <code>var(--accent)</code>, while inline code and blockquotes
                      adapt seamlessly across Light and Dark themes.
                    </p>
                    <blockquote>
                      Good typography is invisible until you remove it — clear hierarchy lets readers
                      scan feeds effortlessly and settle into long articles without fatigue.
                    </blockquote>
                    <pre>
                      <code>{`const cutoff = getArchiveCutoffMs(user.plan);\n// Non-destructive read-window retention`}</code>
                    </pre>
                    <ul>
                      <li>Images clamp to <code>max-width: min(100%, 720px)</code> and <code>max-height: min(65vh, 540px)</code>.</li>
                      <li>Line length stays comfortable in narrow, medium, and wide reading widths.</li>
                    </ul>
                  </article>
                </SectionCard>
              </>
            )}

            {/* ── ICONS & DENSITY ────────────────────────────────────── */}
            {activeTab === 'icons' && (
              <>
                <SectionCard
                  title="Optical Stroke Consistency"
                  description="Global CSS enforces stroke-width: 1.6px with vector-effect: non-scaling-stroke on all Lucide icons."
                >
                  <div className="flex flex-wrap items-end gap-6">
                    {[
                      { size: 'w-3.5 h-3.5', px: '14px', note: 'Inline badges' },
                      { size: 'w-4 h-4', px: '16px', note: 'Desktop rows & toolbar' },
                      { size: 'w-[18px] h-[18px]', px: '18px', note: 'Stream Header & mobile' },
                      { size: 'w-5 h-5', px: '20px', note: 'Mobile primary actions' },
                      { size: 'w-6 h-6', px: '24px', note: 'Empty states & heroes' },
                    ].map((s) => (
                      <div key={s.px} className="flex flex-col items-center gap-1.5">
                        <div
                          className="w-12 h-12 rounded-lg border flex items-center justify-center"
                          style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border)' }}
                        >
                          <Rss className={s.size} />
                        </div>
                        <span className="text-[11px] font-mono font-semibold">{s.px}</span>
                        <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                          {s.note}
                        </span>
                      </div>
                    ))}
                  </div>
                </SectionCard>

                <SectionCard
                  title="Core Icon Inventory"
                  description="Canonical Lucide icons paired with Wellspring domain concepts"
                >
                  <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2">
                    {CORE_ICONS.map(({ name, usage, Icon }) => (
                      <div
                        key={name}
                        className="p-2.5 rounded-lg border flex flex-col items-center text-center gap-1.5"
                        style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border)' }}
                      >
                        <Icon className="w-5 h-5" />
                        <span className="text-[11px] font-mono font-medium truncate max-w-full">
                          {name}
                        </span>
                        <span
                          className="text-[10px] leading-tight"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {usage}
                        </span>
                      </div>
                    ))}
                  </div>
                </SectionCard>

                <SectionCard
                  title="Folder Emoji, Favicons & Radius Scale"
                  description="How folder emojis replace the default folder icon, alongside radius tokens"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <div className="text-xs font-semibold">Folder & Feed Identity</div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-md border text-xs font-medium"
                          style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border)' }}
                        >
                          <FolderIcon className="w-4 h-4" style={{ color: 'var(--text-secondary)' }} />
                          <span>Default folder</span>
                        </span>
                        <span
                          className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-md border text-xs font-medium"
                          style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border)' }}
                        >
                          <span className="text-sm leading-none">🚀</span>
                          <span>Emoji folder</span>
                        </span>
                        <span
                          className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-md border text-xs font-medium"
                          style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border)' }}
                        >
                          <Rss className="w-4 h-4 opacity-70" />
                          <span>Fallback feed</span>
                        </span>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="text-xs font-semibold">Border Radius Scale</div>
                      <div className="flex flex-wrap items-center gap-2">
                        {[
                          { cls: 'rounded', label: '4px · pills / Keycaps' },
                          { cls: 'rounded-md', label: '6px · buttons / rows' },
                          { cls: 'rounded-lg', label: '8px · frame / inputs' },
                          { cls: 'rounded-xl', label: '12px · cards / Popovers' },
                        ].map((r) => (
                          <span
                            key={r.label}
                            className={`${r.cls} px-2.5 py-1.5 border text-[11px] font-mono`}
                            style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-strong)' }}
                          >
                            {r.label}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 pt-4 border-t space-y-2" style={{ borderColor: 'var(--border)' }}>
                    <div className="text-xs font-semibold">
                      Touch Ergonomics (§4.3 · @media (pointer: coarse))
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                      {[
                        { cls: '.touch-icon-btn', spec: 'min-width: 40px; min-height: 40px' },
                        { cls: '.touch-action-btn', spec: 'min-height: 40px; px-3 py-2' },
                        { cls: '.touch-row', spec: 'min-height: 44px' },
                      ].map((t) => (
                        <div
                          key={t.cls}
                          className="p-2.5 rounded-lg border"
                          style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border)' }}
                        >
                          <code className="text-[11px] font-mono font-semibold">{t.cls}</code>
                          <div className="text-[11px] mt-0.5 font-mono" style={{ color: 'var(--text-muted)' }}>
                            {t.spec}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </SectionCard>
              </>
            )}

            {/* ── CONTROLS & INPUTS ──────────────────────────────────── */}
            {activeTab === 'controls' && (
              <>
                <SectionCard
                  title="Buttons"
                  description="Action hierarchy from primary accent CTAs to ghost icon controls"
                >
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => onToast('Primary button clicked')}
                      className="touch-action-btn px-3.5 py-1.5 rounded-lg text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer hover:opacity-90 transition-opacity"
                      style={{ backgroundColor: 'var(--accent)' }}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Primary action</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onToast('Secondary button clicked')}
                      className="touch-action-btn px-3 py-1.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--bg-hover)] cursor-pointer transition-colors"
                      style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Secondary</span>
                    </button>

                    <button
                      type="button"
                      className="touch-action-btn px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                      style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Accent subtle</span>
                    </button>

                    <button
                      type="button"
                      className="touch-action-btn px-3 py-1.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--bg-hover)] cursor-pointer transition-colors"
                      style={{ borderColor: 'var(--border-strong)', color: 'var(--danger)' }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Destructive</span>
                    </button>

                    <button
                      type="button"
                      disabled
                      className="px-3 py-1.5 rounded-lg text-xs font-medium text-white inline-flex items-center gap-1.5 opacity-50 cursor-not-allowed"
                      style={{ backgroundColor: 'var(--accent)' }}
                    >
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Loading / Disabled</span>
                    </button>

                    <button
                      type="button"
                      title="Ghost icon button"
                      aria-label="Ghost icon button"
                      className="touch-icon-btn p-1.5 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer transition-colors"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <Settings className="w-4 h-4" />
                    </button>
                  </div>
                </SectionCard>

                <SectionCard
                  title="Segmented Controls & Keycaps (§5)"
                  description="Filter Switcher (Unread/All), Layout Switcher (1–5), and desktop-only Keycaps (hidden below md)"
                >
                  <div className="flex flex-wrap items-center gap-4">
                    <div
                      className="inline-flex items-center p-0.5 rounded-md border text-xs"
                      style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
                    >
                      {(['unread', 'all'] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setSampleFilter(mode)}
                          className="px-2.5 py-1 rounded capitalize font-medium cursor-pointer transition-colors"
                          style={{
                            backgroundColor: sampleFilter === mode ? 'var(--bg-surface)' : 'transparent',
                            color: sampleFilter === mode ? 'var(--text-primary)' : 'var(--text-muted)',
                            boxShadow: sampleFilter === mode ? '0 1px 2px rgba(0,0,0,0.08)' : undefined,
                          }}
                        >
                          {mode}
                        </button>
                      ))}
                    </div>

                    <div
                      className="inline-flex items-center p-0.5 rounded-md border"
                      style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
                    >
                      {(
                        [
                          { id: 'list', Icon: List, label: 'List' },
                          { id: 'expanded', Icon: AlignJustify, label: 'Expanded' },
                          { id: 'column', Icon: Columns2, label: 'Column' },
                          { id: 'card', Icon: LayoutGrid, label: 'Card' },
                          { id: 'magazine', Icon: Newspaper, label: 'Magazine' },
                        ] as const
                      ).map(({ id, Icon, label }) => {
                        const active = sampleView === id;
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => setSampleView(id)}
                            title={label}
                            aria-label={label}
                            className="p-1.5 rounded cursor-pointer transition-colors"
                            style={{
                              backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                              color: active ? 'var(--accent)' : 'var(--text-muted)',
                            }}
                          >
                            <Icon className="w-4 h-4" />
                          </button>
                        );
                      })}
                    </div>

                    <div className="hidden md:flex items-center gap-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                      <span>Keycaps:</span>
                      <kbd>⌘K</kbd>
                      <kbd>⌘,</kbd>
                      <kbd>j</kbd>
                      <kbd>k</kbd>
                      <kbd>m</kbd>
                    </div>
                  </div>
                </SectionCard>

                <SectionCard
                  title="Form Fields & Toggles"
                  description="Inputs, dropdowns, toggles, checkboxes, and range sliders"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                        Search input
                      </label>
                      <div className="relative">
                        <Search
                          className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                          style={{ color: 'var(--text-muted)' }}
                        />
                        <input
                          type="text"
                          value={sampleSearch}
                          onChange={(e) => setSampleSearch(e.target.value)}
                          placeholder="Filter feeds by title or URL…"
                          className="w-full h-9 pl-8 pr-8 rounded-lg border text-xs outline-none"
                          style={{
                            backgroundColor: 'var(--bg-canvas)',
                            borderColor: 'var(--border-strong)',
                            color: 'var(--text-primary)',
                          }}
                        />
                        {sampleSearch && (
                          <button
                            type="button"
                            onClick={() => setSampleSearch('')}
                            className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded hover:bg-[var(--bg-hover)] cursor-pointer"
                            style={{ color: 'var(--text-muted)' }}
                            aria-label="Clear input"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                        Select dropdown
                      </label>
                      <select
                        value={sampleSelect}
                        onChange={(e) => setSampleSelect(e.target.value)}
                        className="w-full h-9 px-2.5 rounded-lg border text-xs outline-none cursor-pointer"
                        style={{
                          backgroundColor: 'var(--bg-canvas)',
                          borderColor: 'var(--border-strong)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        <option value="twilight">Twilight (Default)</option>
                        <option value="forest">Forest</option>
                        <option value="plum">Plum</option>
                        <option value="slate">Slate</option>
                      </select>
                    </div>

                    <div className="flex items-center justify-between gap-3 p-3 rounded-lg border" style={{ borderColor: 'var(--border)' }}>
                      <div>
                        <div className="text-xs font-medium">Toggle switch</div>
                        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          Mark articles read on scroll
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={sampleToggle}
                        onClick={() => setSampleToggle((v) => !v)}
                        className="w-9 h-5 rounded-full p-0.5 transition-colors cursor-pointer shrink-0 flex items-center"
                        style={{
                          backgroundColor: sampleToggle ? 'var(--accent)' : 'var(--border-strong)',
                          justifyContent: sampleToggle ? 'flex-end' : 'flex-start',
                        }}
                      >
                        <span className="w-4 h-4 rounded-full bg-white shadow-xs block" />
                      </button>
                    </div>

                    <div className="flex flex-col justify-between gap-2 p-3 rounded-lg border" style={{ borderColor: 'var(--border)' }}>
                      <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                        <input
                          type="checkbox"
                          checked={sampleChecked}
                          onChange={(e) => setSampleChecked(e.target.checked)}
                          className="accent-[var(--accent)] rounded cursor-pointer"
                        />
                        <span>Always extract full text for this feed</span>
                      </label>

                      <div className="flex items-center gap-2.5 text-xs">
                        <span style={{ color: 'var(--text-muted)' }}>Font size</span>
                        <input
                          type="range"
                          min={14}
                          max={22}
                          value={sampleSlider}
                          onChange={(e) => setSampleSlider(Number(e.target.value))}
                          className="flex-1 accent-[var(--accent)] cursor-pointer"
                        />
                        <span className="font-mono tabular-nums text-[11px] w-8 text-right">
                          {sampleSlider}px
                        </span>
                      </div>
                    </div>
                  </div>
                </SectionCard>
              </>
            )}

            {/* ── COMPONENTS & PATTERNS ──────────────────────────────── */}
            {activeTab === 'components' && (
              <>
                <SectionCard
                  title="Badges & Pills"
                  description="Count indicators, plan tags, article tags, and status indicators"
                  action={
                    <button
                      type="button"
                      onClick={() => onToast('Sample Wellspring toast notification')}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-medium hover:bg-[var(--bg-hover)] cursor-pointer"
                      style={{ borderColor: 'var(--border-strong)' }}
                    >
                      <Bell className="w-3.5 h-3.5" />
                      <span>Fire toast</span>
                    </button>
                  }
                >
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span
                      className="inline-flex px-1.5 py-0.5 rounded text-[11px] font-semibold tabular-nums"
                      style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}
                    >
                      1,083
                    </span>

                    <span
                      className="inline-flex items-center justify-center min-w-[24px] h-5 px-1.5 rounded text-[11px] font-semibold tabular-nums"
                      style={{ backgroundColor: 'var(--shell-notif-bg)', color: 'var(--shell-notif-text)' }}
                    >
                      24
                    </span>

                    <span
                      className="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide"
                      style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}
                    >
                      Plus
                    </span>

                    <span
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border"
                      style={{
                        borderColor: 'color-mix(in srgb, #7C3AED 35%, transparent)',
                        backgroundColor: 'color-mix(in srgb, #7C3AED 12%, transparent)',
                        color: '#7C3AED',
                      }}
                    >
                      <TagIcon className="w-3 h-3" />
                      <span>longreads</span>
                    </span>

                    <span
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium"
                      style={{
                        backgroundColor: 'color-mix(in srgb, var(--danger) 14%, transparent)',
                        color: 'var(--danger)',
                      }}
                    >
                      Error: HTTP 404
                    </span>
                  </div>
                </SectionCard>

                <SectionCard
                  title="Interactive Stream Row & Selected Bar"
                  description="List row unread/read contrast, 3px left selection bar using var(--accent), and quick actions"
                >
                  <div className="rounded-lg border overflow-hidden divide-y" style={{ borderColor: 'var(--border)' }}>
                    <div
                      onClick={() => setSampleExpandedRow((v) => !v)}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer transition-colors"
                      style={{
                        borderLeft: sampleExpandedRow ? '3px solid var(--accent)' : '3px solid transparent',
                        backgroundColor: sampleExpandedRow ? 'var(--bg-active-row)' : 'var(--bg-canvas)',
                      }}
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSampleRowRead((v) => !v);
                          }}
                          title={sampleRowRead ? 'Mark unread' : 'Mark read'}
                          className="p-0.5 rounded cursor-pointer"
                          style={{ color: sampleRowRead ? 'var(--text-muted)' : 'var(--accent)' }}
                        >
                          <CheckCircle2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSampleStarred((v) => !v);
                          }}
                          title="Star"
                          className="p-0.5 rounded cursor-pointer"
                          style={{ color: sampleStarred ? 'var(--star)' : 'var(--text-muted)' }}
                        >
                          <Star className="w-4 h-4" fill={sampleStarred ? 'currentColor' : 'none'} />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSampleReadLater((v) => !v);
                          }}
                          title="Read later"
                          className="p-0.5 rounded cursor-pointer"
                          style={{ color: sampleReadLater ? 'var(--accent)' : 'var(--text-muted)' }}
                        >
                          <Bookmark className="w-4 h-4" fill={sampleReadLater ? 'currentColor' : 'none'} />
                        </button>
                        <span
                          className={`text-sm truncate ${sampleRowRead ? 'font-normal' : 'font-semibold'}`}
                          style={{ color: sampleRowRead ? 'var(--text-read)' : 'var(--text-primary)' }}
                        >
                          Building Fast Edge Readers with Cloudflare D1 and Hono
                        </span>
                      </div>
                      <span className="text-xs tabular-nums shrink-0" style={{ color: 'var(--text-muted)' }}>
                        2h
                      </span>
                    </div>

                    <div
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                      style={{
                        borderLeft: '3px solid transparent',
                        backgroundColor: 'var(--bg-canvas)',
                      }}
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
                        <Star className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
                        <Bookmark className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
                        <span className="text-sm truncate" style={{ color: 'var(--text-read)' }}>
                          Already read article row — muted contrast using --text-read
                        </span>
                      </div>
                      <span className="text-xs tabular-nums shrink-0" style={{ color: 'var(--text-muted)' }}>
                        1d
                      </span>
                    </div>
                  </div>
                </SectionCard>

                <SectionCard
                  title="Sidebar Tree Specimen (Themed Surface)"
                  description="Shows how .shell-sidebar tokens adapt automatically to the active Shell Theme"
                >
                  <div
                    className="shell-sidebar rounded-lg border p-2 max-w-xs space-y-0.5"
                    style={{
                      backgroundColor: 'var(--shell-sidebar-bg)',
                      borderColor: 'var(--shell-workspace-border)',
                    }}
                  >
                    <div
                      className="px-2.5 py-1.5 rounded-md flex items-center justify-between text-[13px] font-semibold"
                      style={{
                        backgroundColor: 'var(--bg-selected)',
                        color: 'var(--shell-sidebar-selected-text)',
                      }}
                    >
                      <span className="flex items-center gap-2">
                        <Inbox className="w-4 h-4" />
                        <span>All Articles</span>
                      </span>
                      <span className="text-xs tabular-nums">124</span>
                    </div>

                    <button
                      type="button"
                      onClick={() => setSampleFolderOpen((v) => !v)}
                      className="w-full px-1.5 py-1.5 rounded-md flex items-center justify-between text-[13px] font-medium hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <span className="flex items-center gap-1.5">
                        {sampleFolderOpen ? (
                          <ChevronDown className="w-3.5 h-3.5 opacity-70" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5 opacity-70" />
                        )}
                        <span className="text-sm leading-none">🚀</span>
                        <span>Tech & Engineering</span>
                      </span>
                      <span className="text-xs tabular-nums opacity-75">42</span>
                    </button>

                    {sampleFolderOpen && (
                      <div className="pl-6 space-y-0.5">
                        <div className="px-2 py-1 rounded-md flex items-center justify-between text-[13px] hover:bg-[var(--bg-hover)]">
                          <span className="flex items-center gap-2 truncate">
                            <Rss className="w-3.5 h-3.5 opacity-70 shrink-0" />
                            <span className="truncate font-medium">Cloudflare Blog</span>
                          </span>
                          <span className="text-xs tabular-nums opacity-75">21</span>
                        </div>
                        <div className="px-2 py-1 rounded-md flex items-center justify-between text-[13px] hover:bg-[var(--bg-hover)]">
                          <span className="flex items-center gap-2 truncate">
                            <Rss className="w-3.5 h-3.5 opacity-70 shrink-0" />
                            <span className="truncate opacity-80">Lobsters</span>
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                </SectionCard>

                <SectionCard
                  title="Status Banners"
                  description="Slim contextual banners rendered directly beneath the Stream Header"
                >
                  <div className="space-y-2">
                    <div
                      className="px-3.5 py-2 rounded-lg border text-xs flex items-center justify-between gap-2"
                      style={{
                        backgroundColor: 'var(--accent-subtle)',
                        borderColor: 'color-mix(in srgb, var(--accent) 25%, transparent)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <span>
                        <strong>Demo mode:</strong> Changes stay in your browser and reset on reload.
                      </span>
                      <span className="font-semibold" style={{ color: 'var(--accent)' }}>
                        Sign up
                      </span>
                    </div>

                    <div
                      className="px-3.5 py-2 rounded-lg border text-xs flex items-center gap-2"
                      style={{
                        backgroundColor: 'var(--bg-chrome)',
                        borderColor: 'var(--border)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <WifiOff className="w-3.5 h-3.5 shrink-0" />
                      <span>Offline — reading from cached articles. Read actions will sync on reconnect.</span>
                    </div>
                  </div>
                </SectionCard>
                <SectionCard
                  title="Empty State (§6)"
                  description="Purposeful message and next-step CTA when a Stream, Folder, or search has no matching Articles"
                >
                  <div
                    className="rounded-lg border py-8 px-4 text-center space-y-2.5"
                    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border)' }}
                  >
                    <div
                      className="w-10 h-10 rounded-xl mx-auto flex items-center justify-center"
                      style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}
                    >
                      <Inbox className="w-5 h-5" />
                    </div>
                    <div className="text-sm font-semibold">All caught up</div>
                    <p className="text-xs max-w-xs mx-auto" style={{ color: 'var(--text-muted)' }}>
                      No unread articles left in this stream. Switch to All to revisit recent stories.
                    </p>
                    <button
                      type="button"
                      onClick={() => onToast('Switched filter to All')}
                      className="touch-action-btn mt-1 px-3 py-1.5 rounded-lg border text-xs font-medium hover:bg-[var(--bg-hover)] cursor-pointer"
                      style={{ borderColor: 'var(--border-strong)' }}
                    >
                      Show all articles
                    </button>
                  </div>
                </SectionCard>
              </>
            )}

            {/* ── SHELL, LAYOUT & MOTION (§7) ────────────────────────── */}
            {activeTab === 'layout' && (
              <>
                <SectionCard
                  title="Two-Tier App Shell Anatomy"
                  description="Canonical regions documented in GLOSSARY.md"
                  action={
                    <button
                      type="button"
                      onClick={toggleGlossaryOverlay}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium text-white cursor-pointer"
                      style={{ backgroundColor: 'var(--accent)' }}
                    >
                      <Keyboard className="w-3.5 h-3.5" />
                      <span>Toggle Alt+Shift+G Overlay</span>
                    </button>
                  }
                >
                  <div
                    className="rounded-xl p-2 space-y-2 border text-xs"
                    style={{
                      backgroundColor: 'var(--shell-frame-bg)',
                      borderColor: 'var(--shell-workspace-border)',
                      color: 'var(--shell-rail-text)',
                    }}
                  >
                    <div
                      className="h-8 rounded-md px-3 flex items-center justify-between border"
                      style={{
                        backgroundColor: 'var(--shell-search-bg)',
                        borderColor: 'var(--shell-search-border)',
                      }}
                    >
                      <span className="font-semibold">Top Bar (h-11)</span>
                      <span className="opacity-80">Sidebar toggle · Command Palette (⌘K) · Admin / Help</span>
                    </div>

                    <div className="flex gap-2 h-44">
                      <div
                        className="w-16 rounded-md p-2 flex flex-col items-center justify-between border shrink-0"
                        style={{
                          backgroundColor: 'var(--shell-rail-hover)',
                          borderColor: 'var(--shell-rail-border)',
                        }}
                      >
                        <span className="font-semibold text-[11px] text-center">Nav Rail</span>
                        <span className="text-[10px] opacity-75">68px</span>
                      </div>

                      <div
                        className="flex-1 rounded-[8px] border overflow-hidden flex"
                        style={{ borderColor: 'var(--shell-workspace-border)' }}
                      >
                        <div
                          className="w-36 p-2.5 border-r flex flex-col justify-between shrink-0"
                          style={{
                            backgroundColor: 'var(--shell-sidebar-bg)',
                            borderColor: 'var(--shell-sidebar-border)',
                          }}
                        >
                          <span className="font-semibold">Sidebar (256px)</span>
                          <span className="text-[10px] opacity-75">Translucent · Collapsible</span>
                        </div>

                        <div
                          className="flex-1 flex flex-col"
                          style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
                        >
                          <div
                            className="h-9 px-3 border-b flex items-center justify-between"
                            style={{ borderColor: 'var(--border)' }}
                          >
                            <span className="font-semibold">Stream Header (h-12)</span>
                            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              Filter · Views · Refresh
                            </span>
                          </div>
                          <div className="flex-1 p-3 flex flex-col justify-between">
                            <span className="font-medium">Reading Canvas</span>
                            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              Workspace Frame (8px radius) · List / Expanded / Column / Card / Magazine
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </SectionCard>

                <SectionCard
                  title="Motion System (§7.2)"
                  description="Deceleration curve cubic-bezier(0.22, 1, 0.36, 1) — disabled automatically under prefers-reduced-motion."
                  action={
                    <button
                      type="button"
                      onClick={() => {
                        setMotionReplayKey((k) => k + 1);
                        setMotionAccordionOpen((v) => !v);
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-medium hover:bg-[var(--bg-hover)] cursor-pointer"
                      style={{ borderColor: 'var(--border-strong)' }}
                    >
                      <Play className="w-3 h-3" />
                      <span>Replay motion</span>
                    </button>
                  }
                >
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                    <div
                      key={`view-${motionReplayKey}`}
                      className="view-transition-enter p-3 rounded-lg border space-y-1"
                      style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border)' }}
                    >
                      <code className="text-[11px] font-mono font-semibold">.view-transition-enter</code>
                      <div style={{ color: 'var(--text-muted)' }}>160ms · Stream & view switch</div>
                    </div>
                    <div
                      key={`modal-${motionReplayKey}`}
                      className="modal-panel-enter p-3 rounded-lg border space-y-1"
                      style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border)' }}
                    >
                      <code className="text-[11px] font-mono font-semibold">.modal-panel-enter</code>
                      <div style={{ color: 'var(--text-muted)' }}>200ms · Dialogs & Popovers</div>
                    </div>
                    <div
                      key={`toast-${motionReplayKey}`}
                      className="toast-enter p-3 rounded-lg border space-y-1"
                      style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border)' }}
                    >
                      <code className="text-[11px] font-mono font-semibold">.toast-enter</code>
                      <div style={{ color: 'var(--text-muted)' }}>180ms · Toast stack entry</div>
                    </div>
                  </div>

                  <div
                    className="mt-3 p-3 rounded-lg border text-xs"
                    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border)' }}
                  >
                    <button
                      type="button"
                      onClick={() => setMotionAccordionOpen((v) => !v)}
                      className="w-full flex items-center justify-between font-medium cursor-pointer"
                    >
                      <span className="flex items-center gap-1.5">
                        {motionAccordionOpen ? (
                          <ChevronDown className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5" />
                        )}
                        <code className="font-mono text-[11px]">.accordion-grid</code>
                        <span style={{ color: 'var(--text-muted)' }}>· 200ms CSS Grid Disclosure</span>
                      </span>
                      <span className="text-[11px]" style={{ color: 'var(--accent)' }}>
                        {motionAccordionOpen ? 'Collapse' : 'Expand'}
                      </span>
                    </button>
                    <div className="accordion-grid" data-open={motionAccordionOpen ? 'true' : 'false'}>
                      <div className="accordion-grid-inner">
                        <p className="pt-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
                          Smooth 0fr → 1fr Disclosure motion used by Sidebar folder branches alongside the 220ms <code>.sidebar-collapse-shell</code> desktop Sidebar slide.
                        </p>
                      </div>
                    </div>
                  </div>
                </SectionCard>

                <SectionCard
                  title="Dual-Mode UX & Cascade Invariants (§7.1 & §7.3)"
                  description="Rules enforced across Desktop Mode, Mobile Mode, and Tailwind CSS v4 layers"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div
                      className="p-3 rounded-lg border space-y-1.5"
                      style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border)' }}
                    >
                      <div className="font-semibold">Desktop Mode (≥ 768px / md+)</div>
                      <ul className="space-y-1 list-disc pl-4" style={{ color: 'var(--text-secondary)' }}>
                        <li>Persistent 68px Nav Rail + collapsible 256px Sidebar (no desktop Back to reader button)</li>
                        <li>Keyboard-first navigation (<code>j/k</code>, <code>⌘K</code>, <code>⌘,</code>, <code>1–5</code>)</li>
                        <li>3-pane Column Layout available alongside List/Expanded/Card/Magazine</li>
                      </ul>
                    </div>

                    <div
                      className="p-3 rounded-lg border space-y-1.5"
                      style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border)' }}
                    >
                      <div className="font-semibold">Mobile Mode (&lt; 768px) &amp; Cascade</div>
                      <ul className="space-y-1 list-disc pl-4" style={{ color: 'var(--text-secondary)' }}>
                        <li>Mobile Drawer + collapsible Mobile Controls Strip + <code>≥ 40–44px</code> touch targets</li>
                        <li><code>kbd</code> stays inside <code>@layer base</code>; <code>.touch-*</code> &amp; <code>.sidebar-collapse-shell</code> stay inside <code>@layer components</code></li>
                        <li>All Keycaps hidden below <code>md</code>; touch-friendly copy shown instead</li>
                      </ul>
                    </div>
                  </div>
                </SectionCard>
              </>
            )}
          </div>
        </main>
      </div>
    </div>
  );
};
