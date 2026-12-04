import React, { useState } from 'react';
import {
  ArrowRight,
  Check,
  Columns2,
  FileText,
  Filter,
  Keyboard,
  LayoutGrid,
  List,
  Play,
  Rss,
  Smartphone,
  Sparkles,
  X,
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
  time: string;
  title: string;
  excerpt: string;
  fullText: string[];
  tag?: string;
}

const DEMO_ARTICLES: DemoArticle[] = [
  {
    id: 'demo-1',
    source: 'Works in Progress',
    time: '14m ago',
    title: 'How quiet software earns decades of trust',
    excerpt:
      'Tools that respect your attention rarely shout for it. They load fast, stay predictable, and let you export everything you own.',
    fullText: [
      'Tools that respect your attention rarely shout for it. They load fast, stay predictable, and let you export everything you own.',
      'When you subscribe to writers directly through RSS, nothing sits between a published essay and your reading list. No engagement ranking, no disappearing posts, and no algorithmic guesswork.',
    ],
    tag: 'Essays',
  },
  {
    id: 'demo-2',
    source: 'Cloudflare Blog',
    time: '1h ago',
    title: 'Running SQLite close to every reader worldwide',
    excerpt:
      'Moving relational queries and full-text search to the edge cuts page load latency to a fraction of a blink.',
    fullText: [
      'Moving relational queries and full-text search to the edge cuts page load latency to a fraction of a blink.',
      'Combined with keyset pagination and indexed FTS5 search, even archives with tens of thousands of saved articles filter instantaneously.',
    ],
    tag: 'Engineering',
  },
  {
    id: 'demo-3',
    source: 'Quanta Magazine',
    time: '3h ago',
    title: 'The hidden geometry of ocean currents and climate memory',
    excerpt:
      'New satellite measurements reveal how deep eddies transport heat across entire basins over multi-year cycles.',
    fullText: [
      'New satellite measurements reveal how deep eddies transport heat across entire basins over multi-year cycles.',
      'Researchers used high-resolution altimetry to map thousands of swirling mesoscale features that previously slipped between sparse ocean buoys.',
    ],
    tag: 'Science',
  },
  {
    id: 'demo-4',
    source: 'Simon Willison',
    time: '5h ago',
    title: 'Why OPML and Fever API keep the open web portable',
    excerpt:
      'Open sync protocols mean your subscriptions belong to you, whether you read in a browser or a native mobile app.',
    fullText: [
      'Open sync protocols mean your subscriptions belong to you, whether you read in a browser or a native mobile app.',
      'Standard OPML import gets you running in seconds, and Fever sync keeps read state identical in NetNewsWire, Reeder, and Unread.',
    ],
  },
];

type PreviewMode = 'list' | 'column' | 'magazine';

const InteractiveReaderPreview: React.FC = () => {
  const [mode, setMode] = useState<PreviewMode>('column');
  const [selectedId, setSelectedId] = useState<string>(DEMO_ARTICLES[0].id);
  const [fullTextOn, setFullTextOn] = useState<boolean>(false);

  const active = DEMO_ARTICLES.find((a) => a.id === selectedId) ?? DEMO_ARTICLES[0];

  return (
    <div
      className="rounded-xl border overflow-hidden"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-strong)',
        boxShadow: 'var(--shadow-modal)',
      }}
    >
      {/* Preview toolbar */}
      <div
        className="px-3.5 py-2.5 border-b flex items-center justify-between gap-2"
        style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="w-2.5 h-2.5 rounded-full shrink-0"
            style={{ backgroundColor: 'var(--accent)' }}
          />
          <span className="text-xs font-semibold truncate">All Articles</span>
          <span
            className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold tabular-nums shrink-0"
            style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}
          >
            4 unread
          </span>
        </div>

        <div
          className="flex items-center p-0.5 rounded-md border"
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
                <span className="hidden sm:inline">{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Interactive body */}
      {mode === 'column' && (
        <div className="grid grid-cols-1 sm:grid-cols-12 min-h-[300px]">
          <div
            className="sm:col-span-5 border-b sm:border-b-0 sm:border-r divide-y"
            style={{ borderColor: 'var(--border)' }}
          >
            {DEMO_ARTICLES.map((art) => {
              const selected = art.id === active.id;
              return (
                <button
                  key={art.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(art.id);
                    setFullTextOn(false);
                  }}
                  className="w-full text-left px-3.5 py-2.5 transition-colors cursor-pointer block"
                  style={{
                    backgroundColor: selected ? 'var(--bg-active-row)' : 'transparent',
                    borderColor: 'var(--border)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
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
              <div className="flex items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                <span className="font-medium">{active.source}</span>
                {active.tag && (
                  <span
                    className="px-1.5 py-0.5 rounded text-[10px] font-medium"
                    style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}
                  >
                    {active.tag}
                  </span>
                )}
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

            <div className="pt-2.5 border-t flex items-center justify-between gap-2" style={{ borderColor: 'var(--border)' }}>
              <button
                type="button"
                onClick={() => setFullTextOn((v) => !v)}
                className="px-2.5 py-1 rounded-md border text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  borderColor: fullTextOn ? 'var(--accent)' : 'var(--border-strong)',
                  backgroundColor: fullTextOn ? 'var(--accent-subtle)' : 'var(--bg-canvas)',
                  color: fullTextOn ? 'var(--accent)' : 'var(--text-primary)',
                }}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>{fullTextOn ? 'Full text extracted' : 'Load full text'}</span>
              </button>
              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Try clicking layouts above
              </span>
            </div>
          </div>
        </div>
      )}

      {mode === 'list' && (
        <div className="divide-y min-h-[300px]" style={{ borderColor: 'var(--border)' }}>
          {DEMO_ARTICLES.map((art) => {
            const expanded = art.id === active.id;
            return (
              <div key={art.id} style={{ borderColor: 'var(--border)' }}>
                <button
                  type="button"
                  onClick={() => setSelectedId(art.id)}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  style={{ backgroundColor: expanded ? 'var(--bg-active-row)' : 'transparent' }}
                >
                  <div className="min-w-0 flex-1 flex items-center gap-2.5">
                    <span className="text-[11px] font-medium shrink-0 w-28 truncate" style={{ color: 'var(--text-muted)' }}>
                      {art.source}
                    </span>
                    <span className="text-xs font-semibold truncate">{art.title}</span>
                  </div>
                  <span className="text-[11px] shrink-0 tabular-nums" style={{ color: 'var(--text-muted)' }}>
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
                    {art.fullText[0]}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {mode === 'magazine' && (
        <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3 min-h-[300px]">
          {DEMO_ARTICLES.map((art) => {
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
  );
};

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

  const primaryLabel = user ? 'Open reader' : 'Start reading free';

  return (
    <div
      className="min-h-[100dvh] overflow-y-auto"
      style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      {/* Single-line navigation bar (64px) */}
      <header
        className="sticky top-0 z-30 border-b backdrop-blur-md"
        style={{
          backgroundColor: 'color-mix(in srgb, var(--bg-canvas) 90%, transparent)',
          borderColor: 'var(--border)',
        }}
      >
        <div className="max-w-6xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-4">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="flex items-center gap-2.5 shrink-0"
          >
            <div
              className="w-8 h-8 rounded-md flex items-center justify-center text-white"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <Rss className="w-[18px] h-[18px]" />
            </div>
            <span className="font-semibold text-[15px] tracking-tight">Wellspring Reader</span>
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm" style={{ color: 'var(--text-secondary)' }}>
            <a href="#why" className="hover:text-[var(--text-primary)] transition-colors">
              Why Wellspring
            </a>
            <a href="#features" className="hover:text-[var(--text-primary)] transition-colors">
              Features
            </a>
            <a
              href="/pricing"
              onClick={(e) => {
                e.preventDefault();
                onOpenPricing();
              }}
              className="hover:text-[var(--text-primary)] transition-colors"
            >
              Pricing
            </a>
            <a
              href="/demo"
              onClick={(e) => {
                e.preventDefault();
                onStartDemo();
              }}
              className="hover:text-[var(--text-primary)] transition-colors font-medium"
              style={{ color: 'var(--accent)' }}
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
                className="px-3 py-1.5 rounded-md text-xs sm:text-sm font-medium hover:bg-[var(--bg-hover)] transition-colors whitespace-nowrap"
                style={{ color: 'var(--text-secondary)' }}
              >
                Sign in
              </a>
            )}
            <button
              type="button"
              onClick={handlePrimaryCta}
              className="px-3.5 py-2 rounded-md text-xs sm:text-sm font-medium text-white cursor-pointer transition-opacity hover:opacity-90 active:scale-[0.98] whitespace-nowrap"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              {primaryLabel}
            </button>
          </div>
        </div>
      </header>

      <main>
        {/* 1. Asymmetric Split Hero */}
        <section className="max-w-6xl mx-auto px-5 sm:px-8 pt-10 lg:pt-16 pb-16 lg:pb-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-10 items-center">
            <div className="lg:col-span-5">
              <div
                className="text-[11px] font-semibold uppercase tracking-[0.14em] mb-3"
                style={{ color: 'var(--accent)' }}
              >
                Open-web RSS reader
              </div>
              <h1 className="text-4xl sm:text-5xl font-semibold tracking-tight leading-[1.08]">
                Your reading room, without the noise.
              </h1>
              <p
                className="mt-4 text-base leading-relaxed max-w-[46ch]"
                style={{ color: 'var(--text-secondary)' }}
              >
                Follow blogs, journals, and news in chronological order. Zero algorithms, zero ads,
                and instant full-text reading everywhere.
              </p>
              <div className="mt-7 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handlePrimaryCta}
                  className="px-5 py-2.5 rounded-md text-sm font-medium text-white inline-flex items-center gap-2 cursor-pointer transition-opacity hover:opacity-90 active:scale-[0.98] whitespace-nowrap"
                  style={{ backgroundColor: 'var(--accent)' }}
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
                  className="px-5 py-2.5 rounded-md text-sm font-semibold border inline-flex items-center gap-2 cursor-pointer hover:bg-[var(--bg-hover)] transition-colors whitespace-nowrap"
                  style={{
                    borderColor: 'var(--accent)',
                    backgroundColor: 'var(--accent-subtle)',
                    color: 'var(--accent)',
                  }}
                >
                  <Play className="w-4 h-4" />
                  <span>Try live demo</span>
                </a>
              </div>
              <p className="mt-2.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                No account required — try the full reader instantly with preloaded feeds.
              </p>
            </div>

            <div className="lg:col-span-7">
              <InteractiveReaderPreview />
            </div>
          </div>
        </section>

        {/* 2. Why Wellspring is better (Direct 2-column contrast) */}
        <section
          id="why"
          className="border-y py-16 lg:py-20"
          style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
        >
          <div className="max-w-6xl mx-auto px-5 sm:px-8">
            <div className="max-w-2xl">
              <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight">
                Why readers leave algorithmic feeds behind
              </h2>
              <p className="mt-2.5 text-sm sm:text-base leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                Most reading tools bury the writers you chose under recommendation engines, clutter,
                and paywalled lock-in. Wellspring keeps you in charge.
              </p>
            </div>

            <div className="mt-9 grid grid-cols-1 md:grid-cols-2 gap-5">
              <div
                className="rounded-xl border p-6"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
              >
                <div className="text-sm font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Social timelines &amp; bloated readers
                </div>
                <div className="mt-4 space-y-3 text-sm" style={{ color: 'var(--text-secondary)' }}>
                  {[
                    'Algorithms silently hide posts from publications you subscribed to.',
                    'Partial RSS snippets bounce you into popups, trackers, and cookie walls.',
                    'Slow interfaces lag once your feed list passes a hundred sources.',
                    'Proprietary silos make switching apps painful.',
                  ].map((item) => (
                    <div key={item} className="flex items-start gap-2.5">
                      <span
                        className="w-5 h-5 rounded-full inline-flex items-center justify-center shrink-0 mt-0.5"
                        style={{ backgroundColor: 'var(--bg-hover)', color: 'var(--text-muted)' }}
                      >
                        <X className="w-3.5 h-3.5" />
                      </span>
                      <span>{item}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div
                className="rounded-xl border-2 p-6"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--accent)' }}
              >
                <div className="text-sm font-semibold" style={{ color: 'var(--accent)' }}>
                  Wellspring Reader
                </div>
                <div className="mt-4 space-y-3 text-sm" style={{ color: 'var(--text-primary)' }}>
                  {[
                    'Every post arrives in clean chronological order with zero ads on every plan.',
                    'Built-in Mozilla Readability extracts full articles with one click or automatically per feed.',
                    'Edge-backed SQLite and FTS5 search stay instant across thousands of articles.',
                    'One-click OPML import/export and Fever API sync keep your library portable.',
                  ].map((item) => (
                    <div key={item} className="flex items-start gap-2.5">
                      <span
                        className="w-5 h-5 rounded-full inline-flex items-center justify-center shrink-0 mt-0.5"
                        style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}
                      >
                        <Check className="w-3.5 h-3.5" />
                      </span>
                      <span>{item}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 3. Asymmetric 5-cell Feature Bento Grid */}
        <section id="features" className="max-w-6xl mx-auto px-5 sm:px-8 py-16 lg:py-20">
          <div className="max-w-2xl">
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight">
              Built for people who actually read
            </h2>
            <p className="mt-2.5 text-sm sm:text-base leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Fast triage when you are catching up, calm typography when you find something worth
              lingering on.
            </p>
          </div>

          {/* Row 1: 7 + 5 asymmetric split */}
          <div className="mt-9 grid grid-cols-1 md:grid-cols-12 gap-5">
            <div
              className="md:col-span-7 rounded-xl border p-6 flex flex-col justify-between gap-6"
              style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
            >
              <div>
                <div
                  className="w-9 h-9 rounded-lg flex items-center justify-center mb-4"
                  style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}
                >
                  <Columns2 className="w-4 h-4" />
                </div>
                <h3 className="text-lg font-semibold tracking-tight">
                  Five reading layouts, remembered per feed
                </h3>
                <p className="mt-2 text-sm leading-relaxed max-w-[54ch]" style={{ color: 'var(--text-secondary)' }}>
                  Scan news headlines in compact List view, read newsletters in Column view, and
                  browse design or photo sites in Card or Magazine view. Each feed remembers your
                  preferred layout automatically.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {['List', 'Expanded', 'Column', 'Card', 'Magazine'].map((layout) => (
                  <span
                    key={layout}
                    className="px-2.5 py-1 rounded-md border text-xs font-medium"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    {layout}
                  </span>
                ))}
              </div>
            </div>

            <div
              className="md:col-span-5 rounded-xl p-6 text-white flex flex-col justify-between gap-6"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <div>
                <div className="w-9 h-9 rounded-lg bg-white/15 flex items-center justify-center mb-4">
                  <FileText className="w-4 h-4 text-white" />
                </div>
                <h3 className="text-lg font-semibold tracking-tight">
                  Full text for partial RSS feeds
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-white/85">
                  When a site only puts two sentences in its feed, Wellspring extracts the complete
                  article with Mozilla Readability. Turn on Auto full text for any feed once and
                  never click away again.
                </p>
              </div>
              <div className="text-xs font-medium text-white/80">
                Cached globally after the first fetch for instant loads.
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
                Rules &amp; Saved Searches
              </h3>
              <p className="mt-2 text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                Auto-tag, star, or mute noisy keywords as articles arrive. Pin full-text FTS5
                searches as Smart Streams with live unread counts.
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
                <Keyboard className="w-4 h-4" />
              </div>
              <h3 className="text-base font-semibold tracking-tight">
                Keyboard speed, mobile comfort
              </h3>
              <p className="mt-2 text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                Move through hundreds of articles on desktop with a complete keyboard shortcut map, or
                install the PWA on your phone with swipe navigation and mark-read-on-scroll.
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
                Sync with native RSS apps
              </h3>
              <p className="mt-2 text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                Built-in Fever API v3 connects your Wellspring account directly to NetNewsWire,
                Reeder, Unread, and FeedMe across iOS, macOS, and Android.
              </p>
            </div>
          </div>
        </section>

        {/* 4. Pricing overview band */}
        <section
          className="border-y py-16 lg:py-20"
          style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
        >
          <div className="max-w-6xl mx-auto px-5 sm:px-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="max-w-xl">
                <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight">
                  Honest pricing. Ad-free on every plan.
                </h2>
                <p className="mt-2 text-sm sm:text-base" style={{ color: 'var(--text-secondary)' }}>
                  Start free with up to 75 feeds and no credit card. Upgrade annually when you want
                  more feeds, full-archive search, and native app sync.
                </p>
              </div>
              <a
                href="/pricing"
                onClick={(e) => {
                  e.preventDefault();
                  onOpenPricing();
                }}
                className="text-sm font-medium inline-flex items-center gap-1.5 hover:underline shrink-0"
                style={{ color: 'var(--accent)' }}
              >
                <span>Compare plans</span>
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
                  'Up to 75 RSS & Atom feeds',
                  'All 5 views & keyboard shortcuts',
                  '30-day archive & 10 full-text loads/day',
                ],
                highlighted: false,
              },
              {
                name: 'Plus',
                price: '$48',
                cadence: '/ year ($4/mo)',
                points: [
                  'Up to 1,000 feeds, unlimited folders & tags',
                  'Unlimited full-text reading & Fever API sync',
                  '1-year FTS5 archive & 10 regex rules',
                ],
                highlighted: true,
              },
              {
                name: 'Pro',
                price: '$89',
                cadence: '/ year ($7.42/mo)',
                points: [
                  'Up to 5,000 feeds & permanent archive',
                  'Unlimited automation rules & Saved Searches',
                  'Priority 5-10 minute background refresh',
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
                  <div className="mt-5 space-y-2 text-xs sm:text-[13px]" style={{ color: 'var(--text-secondary)' }}>
                    {tier.points.map((pt) => (
                      <div key={pt} className="flex items-start gap-2">
                        <Check className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--accent)' }} />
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

        {/* 5. Final CTA */}
        <section
          className="py-14"
          style={{ backgroundColor: 'var(--bg-canvas)' }}
        >
          <div className="max-w-6xl mx-auto px-5 sm:px-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
            <div>
              <h2 className="text-xl sm:text-2xl font-semibold tracking-tight">
                Ready for calmer daily reading?
              </h2>
              <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
                Create a free account in seconds and import your OPML anytime.
              </p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={handlePrimaryCta}
                className="px-5 py-2.5 rounded-md text-sm font-medium text-white inline-flex items-center gap-2 cursor-pointer transition-opacity hover:opacity-90 active:scale-[0.98] whitespace-nowrap"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                <span>{primaryLabel}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>
      </main>

      <footer
        className="border-t py-6 text-xs"
        style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
      >
        <div className="max-w-6xl mx-auto px-5 sm:px-8 flex flex-col sm:flex-row items-center justify-between gap-3">
          <span>Wellspring Reader. Calm, fast RSS for the open web.</span>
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
    </div>
  );
};
