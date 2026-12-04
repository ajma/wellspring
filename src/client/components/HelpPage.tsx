import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Compass,
  Filter,
  HelpCircle,
  Keyboard,
  Mail,
  Rss,
  Shield,
  Smartphone,
} from 'lucide-react';
import type { User } from '../../shared/types';
import { KEYBOARD_SHORTCUTS, VIEW_LABELS, type ShortcutCategory } from '../../shared/shortcuts';
import {
  buildHelpUrl,
  parseHelpTopic,
  type HelpTopic,
  type LegalDoc,
} from '../utils/router';

interface HelpPageProps {
  user: User | null;
  embedded?: boolean;
  sidebarCollapsed?: boolean;
  supportEmail?: string;
  onBack: () => void;
  onOpenPricing: () => void;
  onOpenLegal: (doc: LegalDoc) => void;
  onOpenSettings?: (sectionPath?: string) => void;
}

const TOPICS: Array<{
  id: HelpTopic;
  label: string;
  description: string;
  Icon: React.FC<{ className?: string; style?: React.CSSProperties }>;
}> = [
  {
    id: 'getting-started',
    label: 'Getting Started',
    description: 'Adding Feeds & OPML import',
    Icon: Compass,
  },
  {
    id: 'reading',
    label: 'Reading & Layouts',
    description: 'Views, Article Extractor & read state',
    Icon: BookOpen,
  },
  {
    id: 'shortcuts',
    label: 'Keyboard Shortcuts',
    description: 'Full desktop shortcut reference',
    Icon: Keyboard,
  },
  {
    id: 'organization',
    label: 'Folders, Tags & Rules',
    description: 'Organize & automate your Streams',
    Icon: Filter,
  },
  {
    id: 'sync',
    label: 'Mobile, Offline & APIs',
    description: 'PWA install, offline sync & apps',
    Icon: Smartphone,
  },
  {
    id: 'account',
    label: 'Account, Plans & Support',
    description: 'Plans, export, privacy & contact',
    Icon: Shield,
  },
];

const SHORTCUT_CATEGORIES: ShortcutCategory[] = [
  'Article Navigation',
  'Mark, Star & Tag',
  'Views & Display',
  'Sidebar Navigation',
  'Jump & Quick Access',
];

export const HelpPage: React.FC<HelpPageProps> = ({
  user,
  embedded = false,
  sidebarCollapsed = false,
  supportEmail = 'support@wellspring.app',
  onBack,
  onOpenPricing,
  onOpenLegal,
  onOpenSettings,
}) => {
  const [topic, setTopic] = useState<HelpTopic>(() =>
    typeof window !== 'undefined' ? parseHelpTopic(window.location.pathname) : 'getting-started'
  );

  useEffect(() => {
    const onPop = () => {
      setTopic(parseHelpTopic(window.location.pathname));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const selectTopic = (next: HelpTopic) => {
    setTopic(next);
    const nextUrl = buildHelpUrl(next);
    if (typeof window !== 'undefined' && window.location.pathname !== nextUrl) {
      window.history.pushState(null, '', nextUrl);
    }
    if (!embedded) {
      window.scrollTo({ top: 0 });
    }
  };

  const currentTopic = TOPICS.find((t) => t.id === topic) ?? TOPICS[0];

  const topicContent = (
    <div className="space-y-6">
      {topic === 'getting-started' && (
        <article className="space-y-6">
          <div>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
              Getting Started with Wellspring Reader
            </h1>
            <p className="mt-2 text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Wellspring Reader brings all your RSS, Atom, and JSON Feeds into one calm, fast
              workspace with zero ads or algorithmic sorting.
            </p>
          </div>

          <div
            className="rounded-xl border p-5 space-y-3 text-sm leading-relaxed"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
          >
            <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
              1. Subscribe to any Feed or website
            </h2>
            <p>
              Click the <strong style={{ color: 'var(--text-primary)' }}>+ Add</strong> button in the
              Nav Rail (or press <kbd className="hidden md:inline">a</kbd> on desktop) and paste either a
              direct RSS/Atom/JSON Feed URL or a regular website homepage — Wellspring automatically
              discovers the site’s Feed link for you.
            </p>
            <p>
              New to RSS? Choose a few hand-picked publications from the{' '}
              <strong style={{ color: 'var(--text-primary)' }}>Starter Pack</strong> inside the Add Feed
              dialog to populate your reader in one click.
            </p>
          </div>

          <div
            className="rounded-xl border p-5 space-y-3 text-sm leading-relaxed"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
          >
            <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
              2. Import or export OPML anytime
            </h2>
            <p>
              Switching from Feedbin, Miniflux, FreshRSS, or NetNewsWire? Upload your{' '}
              <code className="font-mono text-xs">.opml</code> file inside{' '}
              <strong style={{ color: 'var(--text-primary)' }}>Add Feed → Import OPML</strong> or{' '}
              <strong style={{ color: 'var(--text-primary)' }}>Settings → Data &amp; Import</strong>.
              Your Folder structure is preserved automatically.
            </p>
            <p>
              You can export your complete Subscriptions list as standard OPML at any time from{' '}
              {user && onOpenSettings ? (
                <button
                  type="button"
                  onClick={() => onOpenSettings('/settings/data')}
                  className="font-medium underline underline-offset-2 cursor-pointer"
                  style={{ color: 'var(--accent)' }}
                >
                  Settings → Data &amp; Import
                </button>
              ) : (
                <strong style={{ color: 'var(--text-primary)' }}>Settings → Data &amp; Import</strong>
              )}
              .
            </p>
          </div>

          <div
            className="rounded-xl border p-5 space-y-3 text-sm leading-relaxed"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
          >
            <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
              3. Background Feed polling
            </h2>
            <p>
              Wellspring polls active Feeds automatically in the background on a schedule matched to
              your Plan and each site’s publishing velocity. Quiet blogs back off automatically and snap
              back to fast polling as soon as a new Article publishes.
            </p>
          </div>
        </article>
      )}

      {topic === 'reading' && (
        <article className="space-y-6">
          <div>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
              Reading Views &amp; Full-Text Extraction
            </h1>
            <p className="mt-2 text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Pick the layout that fits each Feed — Wellspring remembers your chosen Reading View per
              Feed and Folder automatically.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {Object.entries(VIEW_LABELS).map(([key, info]) => (
              <div
                key={key}
                className="rounded-xl border p-4 space-y-1"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold">{info.label}</span>
                  <kbd className="hidden md:inline-flex text-[11px]">{info.key}</kbd>
                </div>
                <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  {info.description}
                </p>
              </div>
            ))}
          </div>

          <div
            className="rounded-xl border p-5 space-y-3 text-sm leading-relaxed"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
          >
            <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
              Article Extractor (full text for partial Feeds)
            </h2>
            <p>
              When a publisher only puts a short summary in their RSS Feed, click{' '}
              <strong style={{ color: 'var(--text-primary)' }}>Load full text</strong> (or press{' '}
              <kbd className="hidden md:inline">w</kbd>) to extract the clean full Article right inside
              Wellspring.
            </p>
            <p>
              You can also turn on <strong style={{ color: 'var(--text-primary)' }}>Auto full text</strong>{' '}
              per Subscription in{' '}
              {user && onOpenSettings ? (
                <button
                  type="button"
                  onClick={() => onOpenSettings('/settings/feeds')}
                  className="font-medium underline underline-offset-2 cursor-pointer"
                  style={{ color: 'var(--accent)' }}
                >
                  Settings → Feeds, Folders &amp; Tags
                </button>
              ) : (
                <strong style={{ color: 'var(--text-primary)' }}>Settings → Feeds, Folders &amp; Tags</strong>
              )}{' '}
              so every new Article from that Feed opens in full text automatically.
            </p>
          </div>

          <div
            className="rounded-xl border p-5 space-y-3 text-sm leading-relaxed"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
          >
            <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
              Read state, Mark All Read &amp; 30-day cutoff
            </h2>
            <ul className="list-disc pl-5 space-y-1.5">
              <li>
                Enable <strong style={{ color: 'var(--text-primary)' }}>Mark read on scroll</strong> in
                Settings to automatically mark Articles read as you scroll past them.
              </li>
              <li>
                Accidentally clicked <strong style={{ color: 'var(--text-primary)' }}>Mark all read</strong>?
                Use the instant <strong style={{ color: 'var(--text-primary)' }}>Undo</strong> button in
                the toast notification to restore your exact previous unread state.
              </li>
              <li>
                To keep unread counts fast and meaningful, read Articles older than{' '}
                <strong style={{ color: 'var(--text-primary)' }}>30 days</strong> cannot be marked back
                to unread (you can still Star or add them to Read Later anytime).
              </li>
            </ul>
          </div>
        </article>
      )}

      {topic === 'shortcuts' && (
        <article className="space-y-6">
          <div>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
              Keyboard Shortcuts
            </h1>
            <p className="mt-2 text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Every action in Wellspring Reader is reachable from your keyboard on desktop. Press{' '}
              <kbd>?</kbd> anytime while reading to pop open the quick shortcuts overlay.
            </p>
          </div>

          <div className="space-y-5">
            {SHORTCUT_CATEGORIES.map((category) => {
              const items = KEYBOARD_SHORTCUTS.filter((s) => s.category === category);
              return (
                <section
                  key={category}
                  className="rounded-xl border overflow-hidden"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
                >
                  <div
                    className="px-4 py-2.5 border-b text-xs font-semibold uppercase tracking-wider"
                    style={{
                      backgroundColor: 'var(--bg-chrome)',
                      borderColor: 'var(--border)',
                      color: 'var(--text-muted)',
                    }}
                  >
                    {category}
                  </div>
                  <div className="divide-y" style={{ borderColor: 'var(--border)' }}>
                    {items.map((item) => (
                      <div
                        key={`${category}-${item.keys.join('-')}`}
                        className="px-4 py-2.5 flex items-center justify-between gap-4 text-xs"
                      >
                        <span style={{ color: 'var(--text-primary)' }}>{item.description}</span>
                        <span className="flex items-center gap-1 shrink-0">
                          {item.keys.map((k, idx) =>
                            k === '/' || k === 'then' ? (
                              <span
                                key={`${k}-${idx}`}
                                className="text-[11px] px-0.5"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                {k}
                              </span>
                            ) : (
                              <kbd key={`${k}-${idx}`} className="text-[11px]">
                                {k}
                              </kbd>
                            )
                          )}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        </article>
      )}

      {topic === 'organization' && (
        <article className="space-y-6">
          <div>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
              Folders, Tags, Rules &amp; Smart Streams
            </h1>
            <p className="mt-2 text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Shape noisy Feeds into a calm daily reading flow using Folders, Tags, automated Rules, and
              Smart Streams.
            </p>
          </div>

          <div
            className="rounded-xl border p-5 space-y-3 text-sm leading-relaxed"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
          >
            <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
              Folders &amp; Tags
            </h2>
            <p>
              Group Subscriptions into <strong style={{ color: 'var(--text-primary)' }}>Folders</strong>{' '}
              (with optional custom emojis and drag-and-drop ordering) to read related Feeds as one
              combined Stream. Use <strong style={{ color: 'var(--text-primary)' }}>Tags</strong> to
              collect individual Articles across any Feed by topic.
            </p>
          </div>

          <div
            className="rounded-xl border p-5 space-y-3 text-sm leading-relaxed"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
          >
            <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
              Automation Rules
            </h2>
            <p>
              Rules run automatically as new Articles arrive (and can also be run retroactively). Match
              on title, author, URL, or content (with regex support on Plus &amp; Pro) to:
            </p>
            <ul className="list-disc pl-5 space-y-1">
              <li>Auto-apply a Tag to matching Articles</li>
              <li>Auto-star or send to Read Later</li>
              <li>Auto-mark read or Mute noisy keywords so they stay out of your Streams</li>
            </ul>
          </div>

          <div
            className="rounded-xl border p-5 space-y-3 text-sm leading-relaxed"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
          >
            <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
              Full-text Search &amp; Smart Streams
            </h2>
            <p>
              Use the Global Search Bar (<kbd className="hidden md:inline">⌘K</kbd> /{' '}
              <kbd className="hidden md:inline">/</kbd>) to jump to any Feed or search across your
              Articles instantly. On the Pro Plan, click{' '}
              <strong style={{ color: 'var(--text-primary)' }}>Save</strong> on any search to pin it in
              your sidebar as a live <strong style={{ color: 'var(--text-primary)' }}>Smart Stream</strong>.
            </p>
          </div>
        </article>
      )}

      {topic === 'sync' && (
        <article className="space-y-6">
          <div>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
              Mobile PWA, Offline Reading &amp; Sync APIs
            </h1>
            <p className="mt-2 text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Read on phones, tablets, flights, or in your favorite native RSS client.
            </p>
          </div>

          <div
            className="rounded-xl border p-5 space-y-3 text-sm leading-relaxed"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
          >
            <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
              Install as a Mobile App (PWA)
            </h2>
            <p>
              Wellspring Reader is an installable Progressive Web App with touch-optimized navigation
              and horizontal swipe gestures between Articles. On iOS Safari tap{' '}
              <strong style={{ color: 'var(--text-primary)' }}>Share → Add to Home Screen</strong>; on
              Android Chrome tap <strong style={{ color: 'var(--text-primary)' }}>Install app</strong>.
            </p>
          </div>

          <div
            className="rounded-xl border p-5 space-y-3 text-sm leading-relaxed"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
          >
            <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
              Offline Reading (Plus &amp; Pro)
            </h2>
            <p>
              On Plus and Pro Plans, Wellspring caches recent unread, Starred, and Read Later Articles
              locally in your browser so you can keep reading offline. Read/star changes queue locally
              and sync automatically when you reconnect.
            </p>
          </div>

          <div
            className="rounded-xl border p-5 space-y-3 text-sm leading-relaxed"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
          >
            <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
              Google Reader &amp; Fever API Sync (Plus &amp; Pro)
            </h2>
            <p>
              Connect native RSS apps like <strong style={{ color: 'var(--text-primary)' }}>NetNewsWire</strong>,{' '}
              <strong style={{ color: 'var(--text-primary)' }}>Reeder</strong>,{' '}
              <strong style={{ color: 'var(--text-primary)' }}>Unread</strong>,{' '}
              <strong style={{ color: 'var(--text-primary)' }}>FeedMe</strong>,{' '}
              <strong style={{ color: 'var(--text-primary)' }}>ReadYou</strong>, or{' '}
              <strong style={{ color: 'var(--text-primary)' }}>NewsFlash</strong> using the{' '}
              <strong style={{ color: 'var(--text-primary)' }}>Google Reader API</strong> (recommended —
              supports full two-way read/star/tag sync, folder editing, and subscribing) or the{' '}
              <strong style={{ color: 'var(--text-primary)' }}>Fever API</strong>. Generate your dedicated
              sync password and copy both server URLs in{' '}
              {user && onOpenSettings ? (
                <button
                  type="button"
                  onClick={() => onOpenSettings('/settings/sync')}
                  className="font-medium underline underline-offset-2 cursor-pointer"
                  style={{ color: 'var(--accent)' }}
                >
                  Settings → Offline &amp; Sync
                </button>
              ) : (
                <strong style={{ color: 'var(--text-primary)' }}>Settings → Offline &amp; Sync</strong>
              )}
              .
            </p>
          </div>
        </article>
      )}

      {topic === 'account' && (
        <article className="space-y-6">
          <div>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
              Account, Plans &amp; Support
            </h1>
            <p className="mt-2 text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Transparent pricing, full data portability, and direct human support.
            </p>
          </div>

          <div
            className="rounded-xl border p-5 space-y-3 text-sm leading-relaxed"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
          >
            <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
              Plans &amp; Archive Window
            </h2>
            <p>
              Wellspring offers a <strong style={{ color: 'var(--text-primary)' }}>Free</strong> Plan
              (75 Feeds, 30-day Archive Window), <strong style={{ color: 'var(--text-primary)' }}>Plus</strong>{' '}
              ($48/yr — 1,000 Feeds, 1-year Archive Window, Fever API, Offline Reading, 10 regex Rules), and{' '}
              <strong style={{ color: 'var(--text-primary)' }}>Pro</strong> ($89/yr — 5,000 Feeds,
              permanent archive, unlimited Rules, Smart Streams).{' '}
              <button
                type="button"
                onClick={onOpenPricing}
                className="font-medium underline underline-offset-2 cursor-pointer"
                style={{ color: 'var(--accent)' }}
              >
                Compare all Plans →
              </button>
            </p>
          </div>

          <div
            className="rounded-xl border p-5 space-y-3 text-sm leading-relaxed"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
          >
            <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
              Privacy, Terms &amp; Account Deletion
            </h2>
            <p>
              Read our{' '}
              <button
                type="button"
                onClick={() => onOpenLegal('privacy')}
                className="font-medium underline underline-offset-2 cursor-pointer"
                style={{ color: 'var(--accent)' }}
              >
                Privacy Policy
              </button>{' '}
              and{' '}
              <button
                type="button"
                onClick={() => onOpenLegal('terms')}
                className="font-medium underline underline-offset-2 cursor-pointer"
                style={{ color: 'var(--accent)' }}
              >
                Terms of Service
              </button>
              . You can export your OPML or permanently delete your account anytime inside{' '}
              {user && onOpenSettings ? (
                <button
                  type="button"
                  onClick={() => onOpenSettings('/settings/account')}
                  className="font-medium underline underline-offset-2 cursor-pointer"
                  style={{ color: 'var(--accent)' }}
                >
                  Settings → Account &amp; Security
                </button>
              ) : (
                <strong style={{ color: 'var(--text-primary)' }}>Settings → Account &amp; Security</strong>
              )}
              .
            </p>
          </div>

          <div
            className="rounded-xl border p-5 space-y-3 text-sm leading-relaxed"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
          >
            <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
              Contact Support
            </h2>
            <p>
              Found a broken Feed, have a billing question, or want to suggest a feature? Send an email
              to{' '}
              <a
                href={`mailto:${supportEmail}`}
                className="font-medium underline underline-offset-2"
                style={{ color: 'var(--accent)' }}
              >
                {supportEmail}
              </a>{' '}
              — your message goes straight to our support inbox and we’ll reply right back to your
              thread.
            </p>
          </div>
        </article>
      )}
    </div>
  );

  // Authenticated mode: rendered inside the Workspace Frame with Top Bar + Nav Rail visible
  if (embedded) {
    return (
      <div
        className="flex-1 flex min-w-0 h-full overflow-hidden"
        style={{ backgroundColor: 'transparent', color: 'var(--text-primary)' }}
      >
        {/* Desktop translucent Help Sidebar */}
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
                  <HelpCircle className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
                  <span className="font-semibold text-[15px] tracking-tight truncate">Help Center</span>
                </div>
              </div>

              <nav
                aria-label="Help topics"
                className="flex-1 overflow-y-auto px-2 py-2.5 space-y-0.5"
              >
                {TOPICS.map(({ id, label, Icon }) => {
                  const active = topic === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => selectTopic(id)}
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
                className="border-t px-3.5 py-3 space-y-1.5 text-xs shrink-0"
                style={{ borderColor: 'var(--border)' }}
              >
                <div className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Need a hand?
                </div>
                <a
                  href={`mailto:${supportEmail}`}
                  className="inline-flex items-center gap-1.5 text-[11.5px] font-medium hover:underline truncate max-w-full"
                  style={{ color: 'var(--accent)' }}
                >
                  <Mail className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{supportEmail}</span>
                </a>
              </div>
            </aside>
          </div>
        </div>

        {/* Main Area inside Workspace Frame */}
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
            <div className="h-12 px-3 sm:px-5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={onBack}
                  className="md:hidden touch-icon-btn p-1.5 -ml-1 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer shrink-0"
                  style={{ color: 'var(--text-secondary)' }}
                  aria-label="Back to reader"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <currentTopic.Icon
                  className="w-4 h-4 shrink-0 hidden md:block"
                  style={{ color: 'var(--accent)' }}
                />
                <span className="font-semibold text-[15px] tracking-tight truncate">
                  {currentTopic.label}
                </span>
                <span
                  className="hidden sm:inline text-xs truncate"
                  style={{ color: 'var(--text-muted)' }}
                >
                  · {currentTopic.description}
                </span>
              </div>

              <a
                href={`mailto:${supportEmail}`}
                className="touch-action-btn px-2.5 py-1.5 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--bg-hover)] shrink-0"
                style={{ borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }}
              >
                <Mail className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Contact support</span>
              </a>
            </div>

            {/* Mobile horizontal topic tabs */}
            <nav
              aria-label="Help topics"
              className="md:hidden flex items-center gap-1.5 px-3 pb-2.5 overflow-x-auto"
            >
              {TOPICS.map(({ id, label, Icon }) => {
                const active = topic === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => selectTopic(id)}
                    className="touch-action-btn px-2.5 py-1.5 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                    style={{
                      backgroundColor: active ? 'var(--accent-subtle)' : 'var(--bg-surface)',
                      borderColor: active ? 'var(--accent)' : 'var(--border)',
                      color: active ? 'var(--accent)' : 'var(--text-secondary)',
                    }}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </nav>
          </header>

          <div className="flex-1 overflow-y-auto px-5 sm:px-8 py-6 sm:py-8">
            <div className="max-w-3xl">{topicContent}</div>
          </div>
        </div>
      </div>
    );
  }

  // Standalone public mode (signed out)
  return (
    <div
      className="min-h-[100dvh] flex flex-col"
      style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      <header
        className="sticky top-0 z-20 border-b"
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
              onBack();
            }}
            className="flex items-center gap-2.5 min-w-0 whitespace-nowrap"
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
            <span className="font-semibold text-sm sm:text-[15px] tracking-tight truncate">
              Wellspring Help Center
            </span>
          </a>

          <div className="flex items-center gap-2 shrink-0">
            <a
              href={`mailto:${supportEmail}`}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium hover:bg-[var(--shell-rail-hover)] transition-colors whitespace-nowrap"
              style={{ borderColor: 'var(--shell-rail-border)', color: 'var(--shell-rail-muted)' }}
            >
              <Mail className="w-3.5 h-3.5" />
              <span>Contact support</span>
            </a>
            <button
              type="button"
              onClick={onBack}
              className="touch-action-btn px-3.5 py-1.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-opacity hover:opacity-90 whitespace-nowrap"
              style={{
                backgroundColor: 'var(--shell-rail-active)',
                borderColor: 'var(--shell-rail-border)',
                color: 'var(--shell-rail-text)',
              }}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to home</span>
            </button>
          </div>
        </div>
      </header>

      {/* Twilight Banner */}
      <section
        className="border-b"
        style={{
          backgroundColor: 'var(--shell-frame-bg)',
          backgroundImage: 'var(--shell-frame-bg-image)',
          borderColor: 'var(--shell-rail-border)',
          color: 'var(--shell-rail-text)',
        }}
      >
        <div className="max-w-6xl mx-auto px-5 sm:px-8 py-8 sm:py-10">
          <div
            className="text-[11px] font-mono font-medium uppercase tracking-[0.12em] mb-2"
            style={{ color: 'var(--shell-sidebar-accent)' }}
          >
            Help Center
          </div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
            Guides, shortcuts &amp; sync setup
          </h1>
          <p className="mt-1.5 text-sm sm:text-base max-w-2xl" style={{ color: 'var(--shell-rail-muted)' }}>
            Everything you need to set up feeds, OPML, rules, and third-party RSS apps.
          </p>
        </div>
      </section>

      <main className="flex-1 max-w-6xl w-full mx-auto px-5 sm:px-8 py-8 sm:py-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <aside className="lg:col-span-3 lg:sticky lg:top-20">
            {/* Mobile/tablet horizontal pills on light canvas */}
            <nav className="flex lg:hidden gap-1.5 overflow-x-auto pb-2" aria-label="Help topics">
              {TOPICS.map((item) => {
                const active = topic === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectTopic(item.id)}
                    className="touch-action-btn text-left px-3 py-2 rounded-lg border transition-colors cursor-pointer shrink-0 flex items-center gap-2 whitespace-nowrap"
                    style={{
                      backgroundColor: active ? 'var(--accent-subtle)' : 'var(--bg-surface)',
                      borderColor: active ? 'var(--accent)' : 'var(--border)',
                      color: active ? 'var(--accent)' : 'var(--text-primary)',
                    }}
                  >
                    <item.Icon
                      className="w-4 h-4 shrink-0"
                      style={{ color: active ? 'var(--accent)' : 'var(--text-muted)' }}
                    />
                    <span className="text-xs font-semibold">{item.label}</span>
                  </button>
                );
              })}
            </nav>

            {/* Desktop Twilight Sidebar panel */}
            <div
              className="hidden lg:block rounded-xl border p-3 space-y-2"
              style={{
                backgroundColor: 'var(--shell-sidebar-bg)',
                borderColor: 'var(--shell-sidebar-border)',
                color: 'var(--shell-sidebar-text-primary)',
              }}
            >
              <div
                className="flex items-center gap-2 px-2.5 pt-1 pb-1.5 text-[11px] font-semibold uppercase tracking-wider"
                style={{ color: 'var(--shell-sidebar-text-muted)' }}
              >
                <HelpCircle className="w-3.5 h-3.5" />
                <span>Help Topics</span>
              </div>

              <nav className="flex flex-col gap-1" aria-label="Help topics">
                {TOPICS.map((item) => {
                  const active = topic === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => selectTopic(item.id)}
                      className={`w-full text-left px-3 py-2 rounded-lg transition-colors cursor-pointer flex items-start gap-2.5 ${
                        active ? '' : 'hover:bg-[var(--shell-sidebar-hover)]'
                      }`}
                      style={{
                        backgroundColor: active ? 'var(--shell-sidebar-selected-bg)' : 'transparent',
                        color: active
                          ? 'var(--shell-sidebar-selected-text)'
                          : 'var(--shell-sidebar-text-secondary)',
                      }}
                    >
                      <item.Icon
                        className="w-4 h-4 mt-0.5 shrink-0"
                        style={{
                          color: active
                            ? 'var(--shell-sidebar-selected-text)'
                            : 'var(--shell-sidebar-text-muted)',
                        }}
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold">{item.label}</div>
                        <div
                          className={`text-[11px] mt-0.5 ${active ? 'opacity-80' : ''}`}
                          style={{
                            color: active
                              ? 'var(--shell-sidebar-selected-text)'
                              : 'var(--shell-sidebar-text-muted)',
                          }}
                        >
                          {item.description}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </nav>

              <div
                className="pt-3 mt-2 border-t px-2.5 pb-1 space-y-1.5 text-xs"
                style={{ borderColor: 'var(--shell-sidebar-border)' }}
              >
                <div className="font-semibold" style={{ color: 'var(--shell-sidebar-text-primary)' }}>
                  Still need help?
                </div>
                <p className="leading-relaxed" style={{ color: 'var(--shell-sidebar-text-muted)' }}>
                  Email us anytime and we’ll reply directly to your inbox.
                </p>
                <a
                  href={`mailto:${supportEmail}`}
                  className="inline-flex items-center gap-1.5 font-medium underline underline-offset-2"
                  style={{ color: 'var(--shell-sidebar-accent)' }}
                >
                  <Mail className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{supportEmail}</span>
                </a>
              </div>
            </div>
          </aside>

          <div className="lg:col-span-9">{topicContent}</div>
        </div>
      </main>

      <footer
        className="border-t py-6 text-xs"
        style={{
          backgroundColor: 'var(--shell-frame-bg)',
          backgroundImage: 'var(--shell-frame-bg-image)',
          borderColor: 'var(--shell-rail-border)',
          color: 'var(--shell-rail-muted)',
        }}
      >
        <div className="max-w-6xl mx-auto px-5 sm:px-8 flex flex-col sm:flex-row items-center justify-between gap-3">
          <span>Wellspring Reader</span>
          <div className="flex items-center gap-5">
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
              href="/privacy"
              onClick={(e) => {
                e.preventDefault();
                onOpenLegal('privacy');
              }}
              className="hover:underline"
            >
              Privacy
            </a>
            <a
              href="/terms"
              onClick={(e) => {
                e.preventDefault();
                onOpenLegal('terms');
              }}
              className="hover:underline"
            >
              Terms
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
};
