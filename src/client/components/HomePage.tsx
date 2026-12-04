import React, { useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  Check,
  Columns2,
  Database,
  FileText,
  Filter,
  Folder,
  Inbox,
  Keyboard,
  LayoutGrid,
  List,
  Mail,
  Play,
  Rss,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import type { User } from '../../shared/types';
import type { LegalDoc } from '../utils/router';

interface HomePageProps {
  user: User | null;
  onGoToAuth: (mode: 'login' | 'register') => void;
  onOpenPricing: () => void;
  onOpenLegal?: (doc: LegalDoc) => void;
  onOpenHelp?: () => void;
  onOpenReader: () => void;
  onStartDemo: () => void;
}

interface DemoArticle {
  id: string;
  source: string;
  folder: 'Engineering' | 'Essays' | 'Science';
  time: string;
  title: string;
  excerpt: string;
  fullText: string[];
}

const DEMO_ARTICLES: DemoArticle[] = [
  {
    id: 'demo-1',
    source: 'Works in Progress',
    folder: 'Essays',
    time: '14m ago',
    title: 'How quiet software earns decades of trust',
    excerpt:
      'Tools that respect your attention stay predictable, load instantaneously, and let you export everything you own in open formats.',
    fullText: [
      'Tools that respect your attention stay predictable, load instantaneously, and let you export everything you own in open formats.',
      'When you follow writers directly over RSS, nothing sits between a published essay and your reading list. No engagement ranking, no disappeared posts, and no algorithmic guesswork.',
    ],
  },
  {
    id: 'demo-2',
    source: 'The Markup',
    folder: 'Engineering',
    time: '1h ago',
    title: 'Why open feeds outlast every social platform',
    excerpt:
      'Independent writers and publications stay reachable directly through standard web feeds—without gatekeepers, ranking shifts, or paywalled timelines.',
    fullText: [
      'Independent writers and publications stay reachable directly through standard web feeds—without gatekeepers, ranking shifts, or paywalled timelines.',
      'Your reading list remains searchable across years of archives, ready on desktop or mobile whenever you want to catch up.',
    ],
  },
  {
    id: 'demo-3',
    source: 'Quanta Magazine',
    folder: 'Science',
    time: '3h ago',
    title: 'The hidden geometry of ocean currents and climate memory',
    excerpt:
      'New satellite measurements reveal how deep eddies transport heat across entire basins over multi-year cycles.',
    fullText: [
      'New satellite measurements reveal how deep eddies transport heat across entire basins over multi-year cycles.',
      'Researchers used high-resolution altimetry to map thousands of swirling mesoscale features that previously slipped between sparse ocean buoys.',
    ],
  },
  {
    id: 'demo-4',
    source: 'Simon Willison',
    folder: 'Engineering',
    time: '5h ago',
    title: 'Why OPML, Google Reader, and Fever APIs keep RSS portable',
    excerpt:
      'Open sync protocols mean your subscriptions belong to you—whether you read in a web browser or a native mobile client.',
    fullText: [
      'Open sync protocols mean your subscriptions belong to you—whether you read in a web browser or a native mobile client.',
      'Standard OPML import and export keep migrations painless on every plan, while Google Reader and Fever API sync connect directly with NetNewsWire, Reeder, Unread, FeedMe, ReadYou, and NewsFlash.',
    ],
  },
];

const PREVIEW_FOLDERS: Array<{ name: DemoArticle['folder']; count: number }> = [
  { name: 'Engineering', count: 2 },
  { name: 'Essays', count: 1 },
  { name: 'Science', count: 1 },
];

type PreviewMode = 'list' | 'column' | 'magazine';

const InteractiveReaderPreview: React.FC = () => {
  const [activeFolder, setActiveFolder] = useState<DemoArticle['folder'] | null>(null);
  const [mode, setMode] = useState<PreviewMode>('column');
  const [selectedId, setSelectedId] = useState<string>(DEMO_ARTICLES[0].id);
  const [fullTextOn, setFullTextOn] = useState<boolean>(false);

  const visibleArticles = activeFolder
    ? DEMO_ARTICLES.filter((a) => a.folder === activeFolder)
    : DEMO_ARTICLES;

  const active =
    visibleArticles.find((a) => a.id === selectedId) ??
    visibleArticles[0] ??
    DEMO_ARTICLES[0];

  const handleSelectFolder = (folder: DemoArticle['folder'] | null) => {
    setActiveFolder(folder);
    setFullTextOn(false);
    const nextList = folder
      ? DEMO_ARTICLES.filter((a) => a.folder === folder)
      : DEMO_ARTICLES;
    if (nextList.length > 0 && !nextList.some((a) => a.id === selectedId)) {
      setSelectedId(nextList[0].id);
    }
  };

  return (
    <div
      className="rounded-xl border overflow-hidden flex"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--shell-workspace-border)',
        color: 'var(--text-primary)',
        boxShadow: 'var(--shadow-modal)',
      }}
    >
      {/* Mini Twilight Sidebar preview */}
      <aside
        className="hidden sm:flex sm:flex-col w-44 shrink-0 border-r justify-between p-2.5 select-none"
        style={{
          backgroundColor: 'var(--shell-sidebar-bg)',
          borderColor: 'var(--shell-sidebar-border)',
          color: 'var(--shell-sidebar-text-primary)',
        }}
        aria-label="Preview stream navigation"
      >
        <div className="space-y-1">
          <div
            className="px-2 py-1 text-[10px] font-mono uppercase tracking-wider"
            style={{ color: 'var(--shell-sidebar-text-muted)' }}
          >
            Streams
          </div>
          <button
            type="button"
            onClick={() => handleSelectFolder(null)}
            className={`w-full px-2.5 py-1.5 rounded-md text-xs font-medium flex items-center justify-between gap-2 cursor-pointer transition-colors ${
              activeFolder === null ? '' : 'hover:bg-[var(--shell-sidebar-hover)]'
            }`}
            style={{
              backgroundColor:
                activeFolder === null ? 'var(--shell-sidebar-selected-bg)' : 'transparent',
              color:
                activeFolder === null
                  ? 'var(--shell-sidebar-selected-text)'
                  : 'var(--shell-sidebar-text-secondary)',
            }}
          >
            <span className="inline-flex items-center gap-1.5 truncate">
              <Inbox className="w-3.5 h-3.5" />
              <span className="truncate">All Articles</span>
            </span>
            <span
              className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold tabular-nums shrink-0"
              style={{
                backgroundColor: 'var(--shell-notif-bg)',
                color: 'var(--shell-notif-text)',
              }}
            >
              {DEMO_ARTICLES.length}
            </span>
          </button>

          <div
            className="px-2 pt-2.5 pb-1 text-[10px] font-mono uppercase tracking-wider"
            style={{ color: 'var(--shell-sidebar-text-muted)' }}
          >
            Folders
          </div>
          {PREVIEW_FOLDERS.map((folder) => {
            const isActive = activeFolder === folder.name;
            return (
              <button
                key={folder.name}
                type="button"
                onClick={() => handleSelectFolder(folder.name)}
                className={`w-full px-2.5 py-1.5 rounded-md text-xs font-medium flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                  isActive ? '' : 'hover:bg-[var(--shell-sidebar-hover)]'
                }`}
                style={{
                  backgroundColor: isActive ? 'var(--shell-sidebar-selected-bg)' : 'transparent',
                  color: isActive
                    ? 'var(--shell-sidebar-selected-text)'
                    : 'var(--shell-sidebar-text-secondary)',
                }}
              >
                <span className="inline-flex items-center gap-1.5 truncate">
                  <Folder className="w-3.5 h-3.5" />
                  <span className="truncate">{folder.name}</span>
                </span>
                <span
                  className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold tabular-nums shrink-0"
                  style={{
                    backgroundColor: 'var(--shell-notif-bg)',
                    color: 'var(--shell-notif-text)',
                  }}
                >
                  {folder.count}
                </span>
              </button>
            );
          })}
        </div>

        <div
          className="pt-2.5 border-t px-2 font-mono text-[10px] truncate"
          style={{
            borderColor: 'var(--shell-sidebar-border)',
            color: 'var(--shell-sidebar-text-muted)',
          }}
        >
          Google Reader · Fever
        </div>
      </aside>

      {/* Reading Canvas */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Stream Header bar */}
        <div
          className="px-3.5 py-2.5 border-b flex items-center justify-between gap-2"
          style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: 'var(--accent)' }}
            />
            <span className="text-xs font-semibold truncate">
              {activeFolder ?? 'All Articles'}
            </span>
            <span
              className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold tabular-nums shrink-0"
              style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}
            >
              {visibleArticles.length} unread
            </span>
          </div>

          <div
            className="flex items-center p-0.5 rounded-md border shrink-0"
            style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border)' }}
            role="tablist"
            aria-label="Preview reading layout"
          >
            {(
              [
                { id: 'list' as const, label: 'List', Icon: List },
                { id: 'column' as const, label: 'Column', Icon: Columns2 },
                { id: 'magazine' as const, label: 'Magazine', Icon: LayoutGrid },
              ]
            ).map(({ id, label, Icon }) => {
              const isSelected = mode === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setMode(id)}
                  className="px-2 py-1 rounded text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors"
                  style={{
                    backgroundColor: isSelected ? 'var(--accent-subtle)' : 'transparent',
                    color: isSelected ? 'var(--accent)' : 'var(--text-muted)',
                  }}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Interactive body */}
        {mode === 'column' && (
          <div className="grid grid-cols-1 sm:grid-cols-12 min-h-[304px] flex-1">
            <div
              className="sm:col-span-5 border-b sm:border-b-0 sm:border-r divide-y"
              style={{ borderColor: 'var(--border)' }}
            >
              {visibleArticles.map((art) => {
                const selected = art.id === active.id;
                return (
                  <button
                    key={art.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(art.id);
                      setFullTextOn(false);
                    }}
                    className="w-full text-left px-3 py-2.5 transition-colors cursor-pointer block border-l-[3px]"
                    style={{
                      backgroundColor: selected ? 'var(--bg-active-row)' : 'transparent',
                      borderColor: 'var(--border)',
                      borderLeftColor: selected ? 'var(--accent)' : 'transparent',
                    }}
                  >
                    <div
                      className="flex items-center justify-between gap-2 text-[11px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <span className="font-medium truncate">{art.source}</span>
                      <span className="shrink-0 tabular-nums">{art.time}</span>
                    </div>
                    <div
                      className="text-xs font-semibold mt-0.5 line-clamp-2 leading-snug"
                      style={{ color: selected ? 'var(--accent)' : 'var(--text-primary)' }}
                    >
                      {art.title}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="sm:col-span-7 p-4 flex flex-col justify-between gap-3">
              <div>
                <div
                  className="flex items-center justify-between gap-2 text-[11px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <span className="font-medium">{active.source}</span>
                  <span
                    className="px-1.5 py-0.5 rounded text-[10px] font-medium"
                    style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}
                  >
                    {active.folder}
                  </span>
                </div>
                <h3 className="text-sm font-semibold mt-1.5 leading-snug">{active.title}</h3>
                <div
                  className="mt-2.5 space-y-2 text-xs leading-relaxed"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {fullTextOn ? (
                    active.fullText.map((p, idx) => <p key={idx}>{p}</p>)
                  ) : (
                    <p>{active.excerpt}</p>
                  )}
                </div>
              </div>

              <div
                className="pt-2.5 border-t flex items-center justify-between gap-2"
                style={{ borderColor: 'var(--border)' }}
              >
                <button
                  type="button"
                  onClick={() => setFullTextOn((v) => !v)}
                  className="px-2.5 py-1 rounded-md border text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors hover:bg-[var(--bg-hover)] whitespace-nowrap shrink-0"
                  style={{
                    borderColor: fullTextOn ? 'var(--accent)' : 'var(--border-strong)',
                    backgroundColor: fullTextOn ? 'var(--accent-subtle)' : 'var(--bg-canvas)',
                    color: fullTextOn ? 'var(--accent)' : 'var(--text-primary)',
                  }}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>{fullTextOn ? 'Full text extracted' : 'Load full text'}</span>
                </button>
                <div
                  className="hidden md:flex items-center gap-1 text-[10px] shrink-0"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <kbd>j</kbd>
                  <kbd>k</kbd>
                  <kbd>f</kbd>
                </div>
              </div>
            </div>
          </div>
        )}

        {mode === 'list' && (
          <div className="divide-y min-h-[304px]" style={{ borderColor: 'var(--border)' }}>
            {visibleArticles.map((art) => {
              const expanded = art.id === active.id;
              return (
                <div key={art.id} style={{ borderColor: 'var(--border)' }}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(art.id)}
                    className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--bg-hover)] cursor-pointer border-l-[3px]"
                    style={{
                      backgroundColor: expanded ? 'var(--bg-active-row)' : 'transparent',
                      borderLeftColor: expanded ? 'var(--accent)' : 'transparent',
                    }}
                  >
                    <div className="min-w-0 flex-1 flex items-center gap-2.5">
                      <span
                        className="text-[11px] font-medium shrink-0 w-28 truncate"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {art.source}
                      </span>
                      <span className="text-xs font-semibold truncate">{art.title}</span>
                    </div>
                    <span
                      className="text-[11px] shrink-0 tabular-nums"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {art.time}
                    </span>
                  </button>
                  {expanded && (
                    <div
                      className="px-4 py-3 text-xs leading-relaxed border-t"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: 'var(--border)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {art.fullText.join(' ')}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {mode === 'magazine' && (
          <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3 min-h-[304px] content-start">
            {visibleArticles.map((art) => {
              const selected = art.id === active.id;
              return (
                <button
                  key={art.id}
                  type="button"
                  onClick={() => setSelectedId(art.id)}
                  className="p-3 rounded-lg border text-left flex flex-col justify-between gap-2 cursor-pointer transition-colors hover:bg-[var(--bg-hover)]"
                  style={{
                    backgroundColor: selected ? 'var(--bg-active-row)' : 'var(--bg-canvas)',
                    borderColor: selected ? 'var(--accent)' : 'var(--border)',
                  }}
                >
                  <div>
                    <div className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                      {art.source} · {art.time}
                    </div>
                    <div className="text-xs font-semibold mt-1 leading-snug">{art.title}</div>
                    <p
                      className="text-[11.5px] mt-1.5 line-clamp-2 leading-relaxed"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {art.excerpt}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

interface SpecItem {
  tag: string;
  title: string;
  description: React.ReactNode;
  Icon: React.FC<{ className?: string }>;
}

const SPEC_LEDGER: SpecItem[] = [
  {
    tag: 'SYNC APIS',
    title: 'Google Reader & Fever sync',
    Icon: Smartphone,
    description:
      'Connect NetNewsWire, Reeder, Unread, FeedMe, ReadYou, or NewsFlash with one revocable sync password—full two-way sync for read state, stars, tags, and folders.',
  },
  {
    tag: 'PORTABILITY',
    title: 'Zero lock-in, OPML on every tier',
    Icon: ArrowLeftRight,
    description:
      'Import your OPML—folders and icons included—and export your complete subscription library anytime, including on the Free plan.',
  },
  {
    tag: 'PRIVACY',
    title: 'No account-linked reading profiles',
    Icon: ShieldCheck,
    description:
      'Your reading history is never tracked or profiled for analytics. Favicons load through a cookie-free proxy, and newsletter tracking pixels are stripped on every plan.',
  },
  {
    tag: 'SIGNAL',
    title: 'Strictly chronological, no forced AI',
    Icon: Filter,
    description:
      'Articles arrive strictly oldest-or-newest first with deterministic keyword and regex rules. No "For You" ranking or unsolicited AI summaries cluttering your stream.',
  },
  {
    tag: 'TRIAGE',
    title: 'Keyboard speed & high density',
    Icon: Keyboard,
    description:
      'Rapid list scanning with Comfort, Compact, and Ultra densities, 5 per-feed layouts, Command Palette quick jump, and a full desktop shortcut map.',
  },
  {
    tag: 'SPEED & ARCHIVE',
    title: 'Fast search & lasting archives',
    Icon: Database,
    description:
      'Instant full-text search across your archive, reliable background polling, and offline reading support so large libraries stay snappy.',
  },
];

export const HomePage: React.FC<HomePageProps> = ({
  user,
  onGoToAuth,
  onOpenPricing,
  onOpenLegal,
  onOpenHelp,
  onOpenReader,
  onStartDemo,
}) => {
  const handlePrimaryCta = () => {
    if (user) {
      onOpenReader();
    } else {
      onGoToAuth('register');
    }
  };

  const primaryLabel = user ? 'Open reader' : 'Start free';

  return (
    <div
      className="min-h-[100dvh] overflow-y-auto"
      style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      {/* Sticky Top Bar (Twilight Outer Frame) */}
      <header
        className="sticky top-0 z-30 border-b"
        style={{
          backgroundColor: 'var(--shell-frame-bg)',
          borderColor: 'var(--shell-rail-border)',
          color: 'var(--shell-rail-text)',
        }}
      >
        <div className="max-w-6xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-4">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="flex items-center gap-2.5 shrink-0 whitespace-nowrap"
            style={{ color: 'var(--shell-rail-text)' }}
          >
            <div
              className="w-8 h-8 rounded-md flex items-center justify-center shrink-0"
              style={{
                backgroundColor: 'var(--shell-brand-bg)',
                color: 'var(--shell-brand-text)',
              }}
            >
              <Rss className="w-[18px] h-[18px]" />
            </div>
            <span className="font-semibold text-[15px] tracking-tight">Wellspring Reader</span>
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm whitespace-nowrap">
            <a
              href="#specs"
              className="hover:opacity-100 transition-opacity"
              style={{ color: 'var(--shell-rail-muted)' }}
            >
              Standards &amp; Sync
            </a>
            <a
              href="#features"
              className="hover:opacity-100 transition-opacity"
              style={{ color: 'var(--shell-rail-muted)' }}
            >
              Features
            </a>
            <a
              href="/pricing"
              onClick={(e) => {
                e.preventDefault();
                onOpenPricing();
              }}
              className="hover:opacity-100 transition-opacity"
              style={{ color: 'var(--shell-rail-muted)' }}
            >
              Pricing
            </a>
            <a
              href="/demo"
              onClick={(e) => {
                e.preventDefault();
                onStartDemo();
              }}
              className="font-medium hover:underline"
              style={{ color: 'var(--shell-sidebar-accent)' }}
            >
              Live Demo
            </a>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            {!user && (
              <a
                href="/login"
                onClick={(e) => {
                  e.preventDefault();
                  onGoToAuth('login');
                }}
                className="touch-action-btn px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap hover:bg-[var(--shell-rail-hover)]"
                style={{ color: 'var(--shell-rail-muted)' }}
              >
                Sign in
              </a>
            )}
            <button
              type="button"
              onClick={handlePrimaryCta}
              className="touch-action-btn px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold cursor-pointer transition-opacity hover:opacity-90 active:scale-[0.98] whitespace-nowrap"
              style={{
                backgroundColor: 'var(--shell-brand-bg)',
                color: 'var(--shell-brand-text)',
              }}
            >
              {primaryLabel}
            </button>
          </div>
        </div>
      </header>

      <main>
        {/* 1. Asymmetric Split Hero (Twilight Outer Frame gradient) */}
        <section
          className="border-b"
          style={{
            backgroundColor: 'var(--shell-frame-bg)',
            backgroundImage: 'var(--shell-frame-bg-image)',
            borderColor: 'var(--shell-rail-border)',
            color: 'var(--shell-rail-text)',
          }}
        >
          <div className="max-w-6xl mx-auto px-5 sm:px-8 pt-10 lg:pt-14 pb-14 lg:pb-16">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
              <div className="lg:col-span-5">
                <div
                  className="text-[11px] font-mono font-medium uppercase tracking-[0.12em] mb-3"
                  style={{ color: 'var(--shell-sidebar-accent)' }}
                >
                  Hosted RSS · Google Reader &amp; Fever Sync · Ad-Free
                </div>
                <h1 className="text-3xl sm:text-[36px] font-semibold tracking-tight leading-[1.1]">
                  Fast hosted RSS, built for power readers.
                </h1>
                <p
                  className="mt-4 text-[15px] sm:text-base leading-relaxed max-w-[46ch]"
                  style={{ color: 'var(--shell-rail-muted)' }}
                >
                  Chronological feeds, full-text extraction, keyword &amp; regex rules, and Google
                  Reader / Fever sync—no ads, no lock-in, no reading profiles.
                </p>
                <div className="mt-7 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={handlePrimaryCta}
                    className="touch-action-btn px-5 py-2.5 rounded-lg text-sm font-semibold inline-flex items-center gap-2 cursor-pointer transition-opacity hover:opacity-90 active:scale-[0.98] whitespace-nowrap"
                    style={{
                      backgroundColor: 'var(--shell-brand-bg)',
                      color: 'var(--shell-brand-text)',
                    }}
                  >
                    <span>{primaryLabel}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <a
                    href="/demo"
                    onClick={(e) => {
                      e.preventDefault();
                      onStartDemo();
                    }}
                    className="touch-action-btn px-5 py-2.5 rounded-lg text-sm font-medium border inline-flex items-center gap-2 cursor-pointer transition-opacity hover:opacity-90 active:scale-[0.98] whitespace-nowrap"
                    style={{
                      backgroundColor: 'var(--shell-rail-active)',
                      borderColor: 'var(--shell-rail-border)',
                      color: 'var(--shell-rail-text)',
                    }}
                  >
                    <Play className="w-4 h-4" />
                    <span>Try live demo</span>
                  </a>
                </div>
              </div>

              <div className="lg:col-span-7">
                <InteractiveReaderPreview />
              </div>
            </div>
          </div>
        </section>

        {/* 2. Power-User Spec Ledger (Reading Canvas) */}
        <section
          id="specs"
          className="border-b py-14 lg:py-16"
          style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border)' }}
        >
          <div className="max-w-6xl mx-auto px-5 sm:px-8">
            <div className="max-w-2xl">
              <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight">
                Everything a serious RSS reader should get right.
              </h2>
              <p
                className="mt-2.5 text-sm sm:text-base leading-relaxed"
                style={{ color: 'var(--text-secondary)' }}
              >
                No algorithmic timelines, no forced AI summaries, no paywalled exports—just open
                protocols and fast triage.
              </p>
            </div>

            <div
              className="mt-8 rounded-xl border overflow-hidden grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-px"
              style={{ backgroundColor: 'var(--border)', borderColor: 'var(--border)' }}
            >
              {SPEC_LEDGER.map(({ tag, title, description, Icon }) => (
                <div
                  key={tag}
                  className="p-6 flex flex-col gap-2.5"
                  style={{ backgroundColor: 'var(--bg-surface)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em]"
                      style={{ color: 'var(--accent)' }}
                    >
                      {tag}
                    </span>
                    <span style={{ color: 'var(--text-muted)' }}>
                      <Icon className="w-4 h-4" />
                    </span>
                  </div>
                  <h3 className="text-sm font-semibold tracking-tight">{title}</h3>
                  <p
                    className="text-[13px] leading-relaxed"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 3. Asymmetric 5-cell Feature Bento (Muted Chrome) */}
        <section
          id="features"
          className="border-b py-16 lg:py-20"
          style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
        >
          <div className="max-w-6xl mx-auto px-5 sm:px-8">
            <div className="max-w-2xl">
              <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight">
                Fast triage when you&rsquo;re behind. Calm prose when you stop.
              </h2>
              <p
                className="mt-2.5 text-sm sm:text-base leading-relaxed"
                style={{ color: 'var(--text-secondary)' }}
              >
                Keyboard-first scanning for hundreds of daily posts, paired with distraction-free
                long-form typography when something earns your focus.
              </p>
            </div>

            {/* Row 1: 7 + 5 asymmetric split */}
            <div className="mt-9 grid grid-cols-1 md:grid-cols-12 gap-5">
              <div
                className="md:col-span-7 rounded-xl border p-6 flex flex-col justify-between gap-6"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
              >
                <div>
                  <div
                    className="w-9 h-9 rounded-lg flex items-center justify-center mb-4"
                    style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}
                  >
                    <Columns2 className="w-4 h-4" />
                  </div>
                  <h3 className="text-lg font-semibold tracking-tight">
                    Five reading layouts, three densities—remembered per feed
                  </h3>
                  <p
                    className="mt-2 text-sm leading-relaxed max-w-[54ch]"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Triage high-volume links in Ultra-compact List view, read essays in 3-pane
                    Column view, or browse visual feeds in Card or Magazine view. Every feed,
                    folder, and tag remembers its own layout.
                  </p>
                </div>

                <div className="space-y-3">
                  <div className="flex flex-wrap gap-2">
                    {['List', 'Expanded', 'Column', 'Card', 'Magazine'].map((layout) => (
                      <span
                        key={layout}
                        className="px-2.5 py-1 rounded-md border text-xs font-medium"
                        style={{
                          backgroundColor: 'var(--bg-chrome)',
                          borderColor: 'var(--border-strong)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        {layout}
                      </span>
                    ))}
                  </div>

                  <div
                    className="hidden md:flex flex-wrap items-center gap-x-4 gap-y-2 pt-2 border-t text-xs"
                    style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <kbd>j</kbd>/<kbd>k</kbd> navigate
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <kbd>m</kbd> read
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <kbd>s</kbd> star
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <kbd>f</kbd> full text
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <kbd>1</kbd>–<kbd>5</kbd> layouts
                    </span>
                  </div>

                  <p className="md:hidden text-xs" style={{ color: 'var(--text-muted)' }}>
                    Installable mobile PWA with swipe prev/next navigation and mark-read-on-scroll.
                  </p>
                </div>
              </div>

              <div
                className="md:col-span-5 rounded-xl border p-6 flex flex-col justify-between gap-6"
                style={{
                  backgroundColor: 'var(--shell-sidebar-bg)',
                  borderColor: 'var(--shell-sidebar-border)',
                  color: 'var(--shell-sidebar-text-primary)',
                }}
              >
                <div>
                  <div
                    className="w-9 h-9 rounded-lg flex items-center justify-center mb-4"
                    style={{
                      backgroundColor: 'var(--shell-sidebar-accent-subtle)',
                      color: 'var(--shell-sidebar-accent)',
                    }}
                  >
                    <FileText className="w-4 h-4" />
                  </div>
                  <h3 className="text-lg font-semibold tracking-tight">
                    Clean full-text reading for partial feeds
                  </h3>
                  <p
                    className="mt-2 text-sm leading-relaxed"
                    style={{ color: 'var(--shell-sidebar-text-secondary)' }}
                  >
                    When a publisher only puts two lines in their feed, load the complete article on
                    demand or enable Auto full text per feed once and skip ad-heavy web pages.
                  </p>
                </div>
                <div
                  className="text-xs font-medium"
                  style={{ color: 'var(--shell-sidebar-text-muted)' }}
                >
                  Cached after the first fetch so repeat opens load instantaneously.
                </div>
              </div>
            </div>

            {/* Row 2: 3 equal cells (exact 5 cells total) */}
            <div className="mt-5 grid grid-cols-1 md:grid-cols-3 gap-5">
              <div
                className="rounded-xl border p-6"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
              >
                <div
                  className="w-9 h-9 rounded-lg flex items-center justify-center mb-4"
                  style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}
                >
                  <Filter className="w-4 h-4" />
                </div>
                <h3 className="text-base font-semibold tracking-tight">
                  Deterministic Rules &amp; Smart Streams
                </h3>
                <p
                  className="mt-2 text-sm leading-relaxed"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Auto-mute noisy topics, mark-read, star, or tag incoming articles using keyword
                  and regex rules. Pin saved search queries as Smart Streams with live unread
                  counts.
                </p>
              </div>

              <div
                className="rounded-xl border p-6"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
              >
                <div
                  className="w-9 h-9 rounded-lg flex items-center justify-center mb-4"
                  style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}
                >
                  <Smartphone className="w-4 h-4" />
                </div>
                <h3 className="text-base font-semibold tracking-tight">
                  Two-Way Sync with Native Apps
                </h3>
                <p
                  className="mt-2 text-sm leading-relaxed"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Built-in Google Reader and Fever APIs keep read state, stars, tags, folders, and
                  subscriptions synchronized with NetNewsWire, Reeder, Unread, FeedMe, ReadYou, and
                  NewsFlash.
                </p>
              </div>

              <div
                className="rounded-xl border p-6"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
              >
                <div
                  className="w-9 h-9 rounded-lg flex items-center justify-center mb-4"
                  style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}
                >
                  <Mail className="w-4 h-4" />
                </div>
                <h3 className="text-base font-semibold tracking-tight">
                  Newsletters Straight to RSS
                </h3>
                <p
                  className="mt-2 text-sm leading-relaxed"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Generate unlimited private inbox addresses on Pro for Substack, Ghost, and email
                  digests—ingested as clean articles with open-tracking pixels automatically
                  stripped.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 4. Honest Annual Pricing Band (Reading Canvas) */}
        <section
          className="border-b py-16 lg:py-20"
          style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border)' }}
        >
          <div className="max-w-6xl mx-auto px-5 sm:px-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="max-w-2xl">
                <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight">
                  Honest annual pricing. Ad-free on every tier.
                </h2>
                <p
                  className="mt-2 text-sm sm:text-base leading-relaxed"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  100% reader-funded—no ads, no VC, no tracking profiles. Free includes 75 feeds and
                  full OPML export; Plus ($48/yr) and Pro ($89/yr) fund reliable background
                  polling, fast archive search, and long-term article storage.
                </p>
              </div>
              <a
                href="/pricing"
                onClick={(e) => {
                  e.preventDefault();
                  onOpenPricing();
                }}
                className="text-sm font-medium inline-flex items-center gap-1.5 hover:underline shrink-0 whitespace-nowrap"
                style={{ color: 'var(--accent)' }}
              >
                <span>Full feature matrix</span>
                <ArrowRight className="w-4 h-4" />
              </a>
            </div>

            <div className="mt-8 grid grid-cols-1 md:grid-cols-3 gap-5">
              {[
                {
                  name: 'Free',
                  price: '$0',
                  cadence: 'forever',
                  points: [
                    'Up to 75 RSS, Atom & JSON feeds',
                    'All 5 views, 3 densities & keyboard shortcuts',
                    '30-day archive, 10 full-text loads/day & OPML export',
                    '1 automation rule; zero ads or reading profiles',
                  ],
                  highlighted: false,
                },
                {
                  name: 'Plus',
                  price: '$48',
                  cadence: '/ year ($4/mo)',
                  points: [
                    'Up to 1,000 feeds, unlimited folders & tags',
                    'Google Reader & Fever API sync + offline PWA sync',
                    'Unlimited full-text article extraction',
                    '1-year searchable archive & 10 regex rules',
                  ],
                  highlighted: true,
                },
                {
                  name: 'Pro',
                  price: '$89',
                  cadence: '/ year ($7.42/mo)',
                  points: [
                    'Up to 5,000 feeds & permanent article archive',
                    'Unlimited Newsletter-to-RSS inboxes (pixels stripped)',
                    'Unlimited regex rules & Smart Streams',
                    'Priority 5–10 minute background refresh',
                  ],
                  highlighted: false,
                },
              ].map((tier) => (
                <div
                  key={tier.name}
                  className="rounded-xl p-6 flex flex-col justify-between"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    border: tier.highlighted
                      ? '2px solid var(--accent)'
                      : '1px solid var(--border)',
                  }}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-base font-semibold">{tier.name}</h3>
                      {tier.highlighted && (
                        <span
                          className="px-2 py-0.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1"
                          style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}
                        >
                          <Sparkles className="w-3 h-3" />
                          Most popular
                        </span>
                      )}
                    </div>
                    <div className="mt-4 flex items-baseline gap-1.5">
                      <span className="text-3xl font-semibold tracking-tight tabular-nums">
                        {tier.price}
                      </span>
                      <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                        {tier.cadence}
                      </span>
                    </div>
                    <div
                      className="mt-5 space-y-2 text-xs sm:text-[13px]"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {tier.points.map((pt) => (
                        <div key={pt} className="flex items-start gap-2">
                          <Check
                            className="w-4 h-4 shrink-0 mt-0.5"
                            style={{ color: 'var(--accent)' }}
                          />
                          <span>{pt}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 5. Closing CTA Band + Footer (Twilight Outer Frame bookend) */}
        <section
          style={{
            backgroundColor: 'var(--shell-frame-bg)',
            backgroundImage: 'var(--shell-frame-bg-image)',
            color: 'var(--shell-rail-text)',
          }}
        >
          <div className="max-w-6xl mx-auto px-5 sm:px-8 py-14 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
            <div>
              <h2 className="text-xl sm:text-2xl font-semibold tracking-tight">
                Import your OPML in ten seconds. Leave anytime.
              </h2>
              <p className="mt-1.5 text-sm" style={{ color: 'var(--shell-rail-muted)' }}>
                No credit card for Free. Or launch the live demo with zero signup.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={handlePrimaryCta}
                className="touch-action-btn px-5 py-2.5 rounded-lg text-sm font-semibold inline-flex items-center gap-2 cursor-pointer transition-opacity hover:opacity-90 active:scale-[0.98] whitespace-nowrap"
                style={{
                  backgroundColor: 'var(--shell-brand-bg)',
                  color: 'var(--shell-brand-text)',
                }}
              >
                <span>{primaryLabel}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <a
                href="/demo"
                onClick={(e) => {
                  e.preventDefault();
                  onStartDemo();
                }}
                className="touch-action-btn px-5 py-2.5 rounded-lg text-sm font-medium border inline-flex items-center gap-2 cursor-pointer transition-opacity hover:opacity-90 active:scale-[0.98] whitespace-nowrap"
                style={{
                  backgroundColor: 'var(--shell-rail-active)',
                  borderColor: 'var(--shell-rail-border)',
                  color: 'var(--shell-rail-text)',
                }}
              >
                <Play className="w-4 h-4" />
                <span>Try live demo</span>
              </a>
            </div>
          </div>

          <footer
            className="border-t py-6 text-xs"
            style={{
              borderColor: 'var(--shell-rail-border)',
              color: 'var(--shell-rail-muted)',
            }}
          >
            <div className="max-w-6xl mx-auto px-5 sm:px-8 flex flex-col sm:flex-row items-center justify-between gap-3">
              <span>Wellspring Reader — open-web RSS, built to last.</span>
              <div className="flex flex-wrap items-center gap-5">
                <a
                  href="/pricing"
                  onClick={(e) => {
                    e.preventDefault();
                    onOpenPricing();
                  }}
                  className="hover:underline"
                >
                  Pricing
                </a>
                <a
                  href="/help"
                  onClick={(e) => {
                    if (onOpenHelp) {
                      e.preventDefault();
                      onOpenHelp();
                    }
                  }}
                  className="hover:underline"
                >
                  Help
                </a>
                <a
                  href="/privacy"
                  onClick={(e) => {
                    if (onOpenLegal) {
                      e.preventDefault();
                      onOpenLegal('privacy');
                    }
                  }}
                  className="hover:underline"
                >
                  Privacy
                </a>
                <a
                  href="/terms"
                  onClick={(e) => {
                    if (onOpenLegal) {
                      e.preventDefault();
                      onOpenLegal('terms');
                    }
                  }}
                  className="hover:underline"
                >
                  Terms
                </a>
                {!user && (
                  <a
                    href="/login"
                    onClick={(e) => {
                      e.preventDefault();
                      onGoToAuth('login');
                    }}
                    className="hover:underline"
                  >
                    Sign in
                  </a>
                )}
              </div>
            </div>
          </footer>
        </section>
      </main>
    </div>
  );
};
