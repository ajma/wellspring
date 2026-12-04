import React from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Minus,
  Rss,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { User } from '../../shared/types';
import type { LegalDoc } from '../utils/router';

interface PricingPageProps {
  user: User | null;
  onBackToReader: () => void;
  onGoToHome?: () => void;
  onGoToAuth: (mode: 'login' | 'register') => void;
  onOpenLegal?: (doc: LegalDoc) => void;
  onOpenHelp?: () => void;
  onSelectPlan?: (plan: 'free' | 'plus' | 'pro') => void;
}

type CellValue = boolean | string | { text: string; soon?: boolean };

interface ComparisonRow {
  feature: string;
  detail?: string;
  free: CellValue;
  plus: CellValue;
  pro: CellValue;
}

interface ComparisonSection {
  title: string;
  rows: ComparisonRow[];
}

const COMPARISON_SECTIONS: ComparisonSection[] = [
  {
    title: 'Reading Experience',
    rows: [
      {
        feature: 'All 5 reading layouts',
        detail: 'List, Expanded, Column, Card, and Magazine views',
        free: true,
        plus: true,
        pro: true,
      },
      {
        feature: 'Full keyboard shortcut map',
        detail: 'j/k navigation, Quick Access, g chords, single-key actions',
        free: true,
        plus: true,
        pro: true,
      },
      {
        feature: 'Light & dark themes, font & density controls',
        free: true,
        plus: true,
        pro: true,
      },
      {
        feature: 'Starring & Read Later queue',
        free: true,
        plus: true,
        pro: true,
      },
      {
        feature: 'Ad-free reading',
        free: true,
        plus: true,
        pro: true,
      },
      {
        feature: 'OPML import & export',
        detail: 'Take your subscriptions anywhere, anytime',
        free: true,
        plus: true,
        pro: true,
      },
    ],
  },
  {
    title: 'Feeds & Organization',
    rows: [
      {
        feature: 'Subscribed feeds',
        free: 'Up to 75',
        plus: 'Up to 1,000',
        pro: 'Up to 5,000',
      },
      {
        feature: 'Folders',
        free: 'Up to 5',
        plus: 'Unlimited',
        pro: 'Unlimited',
      },
      {
        feature: 'Tags',
        free: 'Up to 5',
        plus: 'Unlimited',
        pro: 'Unlimited',
      },
      {
        feature: 'Per-feed layout memory & drag-and-drop order',
        free: true,
        plus: true,
        pro: true,
      },
    ],
  },
  {
    title: 'Search, Extraction & Archive',
    rows: [
      {
        feature: 'Full-text search',
        detail: 'Instant indexed search across title, summary, and author',
        free: 'Last 30 days',
        plus: 'Full archive',
        pro: 'Full archive',
      },
      {
        feature: 'Saved searches & smart streams',
        free: false,
        plus: false,
        pro: 'Unlimited',
      },
      {
        feature: 'Full-text reader',
        detail: 'Fetch clean full articles from partial RSS feeds',
        free: '10 / day',
        plus: 'Unlimited',
        pro: 'Unlimited',
      },
      {
        feature: 'Article history & archive',
        free: '30 days',
        plus: '1 year',
        pro: 'Permanent',
      },
      {
        feature: 'Retain starred & tagged items after unsubscribing',
        free: false,
        plus: true,
        pro: true,
      },
    ],
  },
  {
    title: 'Automation & Refresh',
    rows: [
      {
        feature: 'Background feed polling',
        free: 'Every 30–60 min',
        plus: 'Every 15 min',
        pro: 'Every 5–10 min',
      },
      {
        feature: 'Automation rules',
        detail: 'Auto-mark read, star, mute, or tag incoming articles',
        free: '1 rule',
        plus: 'Up to 10 rules',
        pro: 'Unlimited',
      },
      {
        feature: 'Regex rule matching',
        free: false,
        plus: true,
        pro: true,
      },
      {
        feature: 'Webhook & Slack notifications',
        free: false,
        plus: false,
        pro: { text: 'Included', soon: true },
      },
    ],
  },
  {
    title: 'Integrations & Extras',
    rows: [
      {
        feature: 'Offline reading & sync',
        detail: 'Auto-cache recent unread, Starred & Read Later with background sync on reconnect',
        free: false,
        plus: true,
        pro: true,
      },
      {
        feature: 'Third-party app sync (Google Reader & Fever API)',
        detail: 'Use NetNewsWire, Reeder, Unread, FeedMe, ReadYou, or NewsFlash with Wellspring',
        free: false,
        plus: true,
        pro: true,
      },
      {
        feature: 'Newsletter-to-RSS inbox',
        detail: 'Dedicated email addresses that deliver straight into feeds',
        free: false,
        plus: false,
        pro: 'Unlimited',
      },
      {
        feature: 'AI article summaries & daily digest',
        free: false,
        plus: false,
        pro: { text: 'Included', soon: true },
      },
    ],
  },
];

const FAQS = [
  {
    q: 'Are there ads on the Free plan?',
    a: 'Never. Wellspring Reader is 100% funded by subscriptions—no ads, no sponsored feeds, and no tracking pixels on any tier.',
  },
  {
    q: 'Can I export my feeds if I ever leave?',
    a: 'Yes. Standard OPML export is always available on every plan, including Free, with one click from Preferences.',
  },
  {
    q: 'What happens if I downgrade or cancel?',
    a: 'Your subscriptions, folders, and starred articles remain intact. You keep full access until the end of your billing cycle, and can trim feeds or upgrade again anytime.',
  },
  {
    q: 'Can I upgrade or switch plans anytime?',
    a: 'Yes. You can move between Plus and Pro at any time, with unused time from your current annual term automatically prorated.',
  },
];

const renderCell = (value: CellValue, highlighted = false) => {
  if (value === true) {
    return (
      <span
        className="inline-flex items-center justify-center w-6 h-6 rounded-full"
        style={{
          backgroundColor: highlighted ? 'var(--accent-subtle)' : 'var(--bg-hover)',
          color: 'var(--accent)',
        }}
        aria-label="Included"
      >
        <Check className="w-4 h-4" />
      </span>
    );
  }
  if (value === false) {
    return (
      <span
        className="inline-flex items-center justify-center"
        style={{ color: 'var(--border-strong)' }}
        aria-label="Not included"
      >
        <Minus className="w-4 h-4" />
      </span>
    );
  }
  if (typeof value === 'string') {
    return (
      <span
        className="text-xs sm:text-[13px] font-medium"
        style={{ color: highlighted ? 'var(--text-primary)' : 'var(--text-secondary)' }}
      >
        {value}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center justify-center gap-1.5 flex-wrap">
      <span
        className="text-xs sm:text-[13px] font-medium"
        style={{ color: highlighted ? 'var(--text-primary)' : 'var(--text-secondary)' }}
      >
        {value.text}
      </span>
      {value.soon && (
        <span
          className="px-1.5 py-0.5 rounded text-[10px] font-medium tracking-wide uppercase"
          style={{
            backgroundColor: 'var(--bg-hover)',
            color: 'var(--text-muted)',
          }}
        >
          Soon
        </span>
      )}
    </span>
  );
};

export const PricingPage: React.FC<PricingPageProps> = ({
  user,
  onBackToReader,
  onGoToHome,
  onGoToAuth,
  onOpenLegal,
  onOpenHelp,
  onSelectPlan,
}) => {
  const handlePlanClick = (plan: 'free' | 'plus' | 'pro') => {
    if (onSelectPlan) {
      onSelectPlan(plan);
      return;
    }
    if (user) {
      onBackToReader();
    } else {
      onGoToAuth('register');
    }
  };

  return (
    <div
      className="min-h-[100dvh] flex flex-col overflow-y-auto"
      style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      {/* Top navigation bar (Twilight Outer Frame) */}
      <header
        className="sticky top-0 z-20 border-b"
        style={{
          backgroundColor: 'var(--shell-frame-bg)',
          borderColor: 'var(--shell-rail-border)',
          color: 'var(--shell-rail-text)',
        }}
      >
        <div className="max-w-5xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => (user ? onBackToReader() : onGoToHome ? onGoToHome() : onGoToAuth('login'))}
            className="flex items-center gap-2.5 cursor-pointer whitespace-nowrap"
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
          </button>

          <div className="flex items-center gap-2 shrink-0">
            {user ? (
              <button
                type="button"
                onClick={onBackToReader}
                className="touch-action-btn px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-medium border inline-flex items-center gap-1.5 cursor-pointer transition-opacity hover:opacity-90 whitespace-nowrap"
                style={{
                  backgroundColor: 'var(--shell-rail-active)',
                  borderColor: 'var(--shell-rail-border)',
                  color: 'var(--shell-rail-text)',
                }}
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back to reader</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onGoToAuth('login')}
                  className="touch-action-btn px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium hover:bg-[var(--shell-rail-hover)] cursor-pointer transition-colors whitespace-nowrap"
                  style={{ color: 'var(--shell-rail-muted)' }}
                >
                  Sign in
                </button>
                <button
                  type="button"
                  onClick={() => onGoToAuth('register')}
                  className="touch-action-btn px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold cursor-pointer transition-opacity hover:opacity-90 active:scale-[0.98] whitespace-nowrap"
                  style={{
                    backgroundColor: 'var(--shell-brand-bg)',
                    color: 'var(--shell-brand-text)',
                  }}
                >
                  Start free
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Twilight Hero Band */}
      <section
        className="border-b"
        style={{
          backgroundColor: 'var(--shell-frame-bg)',
          backgroundImage: 'var(--shell-frame-bg-image)',
          borderColor: 'var(--shell-rail-border)',
          color: 'var(--shell-rail-text)',
        }}
      >
        <div className="max-w-5xl mx-auto px-5 sm:px-8 py-12 sm:py-14">
          <div className="max-w-2xl mx-auto text-center">
            <div
              className="text-[11px] font-mono font-medium uppercase tracking-[0.12em] mb-3"
              style={{ color: 'var(--shell-sidebar-accent)' }}
            >
              Annual plans · Ad-free on every tier
            </div>
            <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight leading-tight">
              Simple pricing for reading the open web.
            </h1>
            <p
              className="mt-3.5 text-sm sm:text-base leading-relaxed"
              style={{ color: 'var(--shell-rail-muted)' }}
            >
              Every plan includes all five layouts, keyboard navigation, OPML export, and zero
              ads. Upgrade when you want more feeds, lasting archives, and app sync.
            </p>
          </div>
        </div>
      </section>

      <main className="flex-1 w-full max-w-5xl mx-auto px-5 sm:px-8 py-12 sm:py-14">
        {/* Tier cards */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-5 items-stretch">
          {/* Free */}
          <div
            className="rounded-xl border p-6 flex flex-col justify-between"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
          >
            <div>
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold">Free</h2>
                {user?.plan === 'free' && (
                  <span
                    className="px-2 py-0.5 rounded-full text-[11px] font-medium"
                    style={{ backgroundColor: 'var(--bg-hover)', color: 'var(--text-secondary)' }}
                  >
                    Current plan
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                For casual daily reading with zero ads.
              </p>

              <div className="mt-5 flex items-baseline gap-1">
                <span className="text-3xl font-semibold tracking-tight tabular-nums">$0</span>
                <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  / forever
                </span>
              </div>
              <div className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                No credit card required
              </div>

              <ul className="mt-6 space-y-2.5 text-xs sm:text-[13px]" style={{ color: 'var(--text-secondary)' }}>
                {[
                  'Up to 75 RSS & Atom feeds',
                  'Up to 5 folders & 5 tags',
                  'All 5 views, themes & keyboard shortcuts',
                  '30-day article history & search',
                  '10 full-text loads per day',
                  'Ad-free forever + OPML export',
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <Check className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--accent)' }} />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <button
              type="button"
              onClick={() => handlePlanClick('free')}
              className="mt-7 w-full py-2.5 px-4 rounded-lg text-sm font-medium border transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
              style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
            >
              {user ? 'Open reader' : 'Start free'}
            </button>
          </div>

          {/* Plus (Recommended) */}
          <div
            className="rounded-xl border-2 p-6 flex flex-col justify-between relative"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--accent)',
              boxShadow: 'var(--shadow-modal)',
            }}
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold">Plus</h2>
                {user?.plan === 'plus' ? (
                  <span
                    className="px-2 py-0.5 rounded-full text-[11px] font-semibold"
                    style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}
                  >
                    Current plan
                  </span>
                ) : (
                  <span
                    className="px-2 py-0.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1"
                    style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Most popular
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                For everyday RSS readers who want speed and depth.
              </p>

              <div className="mt-5 flex items-baseline gap-1">
                <span className="text-3xl font-semibold tracking-tight tabular-nums">$48</span>
                <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  / year
                </span>
              </div>
              <div className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Works out to $4/month
              </div>

              <ul className="mt-6 space-y-2.5 text-xs sm:text-[13px]" style={{ color: 'var(--text-secondary)' }}>
                {[
                  'Up to 1,000 feeds & unlimited folders / tags',
                  'Google Reader & Fever API sync + offline reading',
                  'Full-text search across 1-year archive',
                  'Unlimited full-text reading',
                  'Up to 10 automation rules (with regex)',
                  'Faster 15-minute background refresh',
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <Check className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--accent)' }} />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <button
              type="button"
              onClick={() => handlePlanClick('plus')}
              className="mt-7 w-full py-2.5 px-4 rounded-lg text-sm font-medium text-white inline-flex items-center justify-center gap-1.5 transition-opacity hover:opacity-90 cursor-pointer"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <span>{user?.plan === 'plus' ? 'Open reader' : 'Choose Plus'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          {/* Pro */}
          <div
            className="rounded-xl border p-6 flex flex-col justify-between"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
          >
            <div>
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold">Pro</h2>
                <span
                  className="px-2 py-0.5 rounded-full text-[11px] font-medium"
                  style={{
                    backgroundColor: user?.plan === 'pro' ? 'var(--accent-subtle)' : 'var(--bg-chrome)',
                    color: user?.plan === 'pro' ? 'var(--accent)' : 'var(--text-muted)',
                  }}
                >
                  {user?.plan === 'pro' ? 'Current plan' : 'Power archive'}
                </span>
              </div>
              <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                For researchers, analysts, and heavy feed curators.
              </p>

              <div className="mt-5 flex items-baseline gap-1">
                <span className="text-3xl font-semibold tracking-tight tabular-nums">$89</span>
                <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  / year
                </span>
              </div>
              <div className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Works out to $7.42/month
              </div>

              <ul className="mt-6 space-y-2.5 text-xs sm:text-[13px]" style={{ color: 'var(--text-secondary)' }}>
                {[
                  'Up to 5,000 feeds',
                  'Permanent searchable article archive',
                  'Unlimited automation rules & saved searches',
                  'Priority 5–10 minute feed polling',
                  'Newsletter-to-RSS inbox (unlimited addresses)',
                  'AI summaries, digests & webhooks (coming soon)',
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <Check className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--accent)' }} />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <button
              type="button"
              onClick={() => handlePlanClick('pro')}
              className="mt-7 w-full py-2.5 px-4 rounded-lg text-sm font-medium border transition-colors hover:bg-[var(--bg-hover)] cursor-pointer inline-flex items-center justify-center gap-1.5"
              style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
            >
              <span>{user?.plan === 'pro' ? 'Open reader' : 'Choose Pro'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>

        {/* Feature comparison table */}
        <section className="mt-16">
          <div className="mb-6">
            <h2 className="text-xl sm:text-2xl font-semibold tracking-tight">Compare all features</h2>
            <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>
              A clear breakdown of what is included in Free, Plus, and Pro.
            </p>
          </div>

          <div
            className="rounded-xl border overflow-hidden"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-surface)' }}
          >
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse text-left">
                <thead>
                  <tr
                    className="border-b"
                    style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
                  >
                    <th className="py-3.5 px-4 sm:px-5 text-xs font-semibold uppercase tracking-wider w-[44%]" style={{ color: 'var(--text-muted)' }}>
                      Feature
                    </th>
                    <th className="py-3.5 px-3 text-center w-[18.6%]">
                      <div className="text-sm font-semibold">Free</div>
                      <div className="text-xs font-normal mt-0.5" style={{ color: 'var(--text-muted)' }}>
                        $0
                      </div>
                    </th>
                    <th
                      className="py-3.5 px-3 text-center w-[18.6%]"
                      style={{ backgroundColor: 'var(--bg-active-row)' }}
                    >
                      <div className="text-sm font-semibold" style={{ color: 'var(--accent)' }}>
                        Plus
                      </div>
                      <div className="text-xs font-normal mt-0.5" style={{ color: 'var(--text-muted)' }}>
                        $48 / yr
                      </div>
                    </th>
                    <th className="py-3.5 px-3 text-center w-[18.6%]">
                      <div className="text-sm font-semibold">Pro</div>
                      <div className="text-xs font-normal mt-0.5" style={{ color: 'var(--text-muted)' }}>
                        $89 / yr
                      </div>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {COMPARISON_SECTIONS.map((section) => (
                    <React.Fragment key={section.title}>
                      <tr
                        className="border-t"
                        style={{
                          backgroundColor: 'var(--bg-chrome)',
                          borderColor: 'var(--border)',
                        }}
                      >
                        <td
                          colSpan={4}
                          className="py-2 px-4 sm:px-5 text-[11px] font-semibold uppercase tracking-wider"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {section.title}
                        </td>
                      </tr>
                      {section.rows.map((row) => (
                        <tr
                          key={row.feature}
                          className="border-t transition-colors hover:bg-[var(--bg-hover)]/40"
                          style={{ borderColor: 'var(--border)' }}
                        >
                          <td className="py-3 px-4 sm:px-5 align-middle">
                            <div className="text-xs sm:text-[13.5px] font-medium">
                              {row.feature}
                            </div>
                            {row.detail && (
                              <div className="text-[11.5px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                                {row.detail}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3 text-center align-middle">
                            {renderCell(row.free)}
                          </td>
                          <td
                            className="py-3 px-3 text-center align-middle"
                            style={{ backgroundColor: 'var(--bg-active-row)' }}
                          >
                            {renderCell(row.plus, true)}
                          </td>
                          <td className="py-3 px-3 text-center align-middle">
                            {renderCell(row.pro)}
                          </td>
                        </tr>
                      ))}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Trust note + FAQ */}
        <section className="mt-16">
          <div className="flex items-center gap-2 mb-5">
            <ShieldCheck className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <h2 className="text-lg font-semibold tracking-tight">Frequently asked questions</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {FAQS.map((item) => (
              <div
                key={item.q}
                className="rounded-xl border p-5"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
              >
                <h3 className="text-sm font-semibold">{item.q}</h3>
                <p className="mt-1.5 text-xs sm:text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  {item.a}
                </p>
              </div>
            ))}
          </div>
        </section>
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
        <div className="max-w-5xl mx-auto px-5 sm:px-8 flex flex-col sm:flex-row items-center justify-between gap-3">
          <span>Wellspring Reader — calm, fast RSS for the open web.</span>
          <div className="flex flex-wrap items-center gap-4">
            <span>All plans include full OPML import &amp; export.</span>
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
          </div>
        </div>
      </footer>
    </div>
  );
};
