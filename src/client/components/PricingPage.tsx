import React, { useState } from 'react';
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

interface PricingPageProps {
  user: User | null;
  onBackToReader: () => void;
  onGoToAuth: (mode: 'login' | 'register') => void;
  onSelectPlan?: (plan: 'free' | 'plus' | 'pro', billing: 'annual' | 'monthly') => void;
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
        pro: { text: 'Unlimited', soon: true },
      },
      {
        feature: 'Full-text article mobilizer',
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
        feature: 'Third-party app sync (Fever & Google Reader API)',
        detail: 'Use NetNewsWire, Reeder, or Unread with Wellspring',
        free: false,
        plus: { text: 'Included', soon: true },
        pro: { text: 'Included', soon: true },
      },
      {
        feature: 'Newsletter-to-RSS inbox',
        detail: 'Dedicated email addresses that deliver straight into feeds',
        free: false,
        plus: false,
        pro: { text: 'Unlimited', soon: true },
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
    q: 'Can I switch between monthly and annual billing?',
    a: 'Yes. You can switch billing cadence or move between Plus and Pro at any time, with unused time automatically prorated.',
  },
];

const renderCell = (value: CellValue, highlighted = false) => {
  if (value === true) {
    return (
      <span
        className="inline-flex items-center justify-center w-5 h-5 rounded-full"
        style={{
          backgroundColor: highlighted ? 'var(--accent-subtle)' : 'var(--bg-hover)',
          color: 'var(--accent)',
        }}
        aria-label="Included"
      >
        <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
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
  onGoToAuth,
  onSelectPlan,
}) => {
  const [billing, setBilling] = useState<'annual' | 'monthly'>('annual');

  const handlePlanClick = (plan: 'free' | 'plus' | 'pro') => {
    if (onSelectPlan) {
      onSelectPlan(plan, billing);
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
      className="min-h-screen overflow-y-auto"
      style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      {/* Top navigation bar */}
      <header
        className="sticky top-0 z-20 border-b backdrop-blur-md"
        style={{
          backgroundColor: 'color-mix(in srgb, var(--bg-canvas) 88%, transparent)',
          borderColor: 'var(--border)',
        }}
      >
        <div className="max-w-5xl mx-auto px-5 sm:px-8 h-14 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => (user ? onBackToReader() : onGoToAuth('login'))}
            className="flex items-center gap-2.5 cursor-pointer"
          >
            <div
              className="w-7 h-7 rounded-md flex items-center justify-center text-white"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <Rss className="w-3.5 h-3.5" />
            </div>
            <span className="font-semibold text-[15px] tracking-tight">Wellspring Reader</span>
          </button>

          <div className="flex items-center gap-2">
            {user ? (
              <button
                type="button"
                onClick={onBackToReader}
                className="px-3 py-1.5 rounded-md text-xs sm:text-sm font-medium border inline-flex items-center gap-1.5 hover:bg-[var(--bg-hover)] cursor-pointer transition-colors"
                style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to reader</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onGoToAuth('login')}
                  className="px-3 py-1.5 rounded-md text-xs sm:text-sm font-medium hover:bg-[var(--bg-hover)] cursor-pointer transition-colors"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Sign in
                </button>
                <button
                  type="button"
                  onClick={() => onGoToAuth('register')}
                  className="px-3.5 py-1.5 rounded-md text-xs sm:text-sm font-medium text-white cursor-pointer transition-opacity hover:opacity-90"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  Get started free
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-5 sm:px-8 py-12 sm:py-16">
        {/* Hero */}
        <section className="max-w-2xl mx-auto text-center">
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight leading-tight">
            Simple pricing for reading the open web.
          </h1>
          <p
            className="mt-3.5 text-sm sm:text-base leading-relaxed"
            style={{ color: 'var(--text-secondary)' }}
          >
            Every plan includes all five layouts, keyboard navigation, and zero ads. Upgrade when
            you want more feeds, full-archive search, and automation.
          </p>

          {/* Annual / Monthly toggle */}
          <div className="mt-7 inline-flex items-center gap-1 p-1 rounded-lg border" style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}>
            <button
              type="button"
              onClick={() => setBilling('annual')}
              className="px-3.5 py-1.5 rounded-md text-xs sm:text-sm font-medium transition-colors cursor-pointer inline-flex items-center gap-2"
              style={{
                backgroundColor: billing === 'annual' ? 'var(--bg-canvas)' : 'transparent',
                color: billing === 'annual' ? 'var(--text-primary)' : 'var(--text-muted)',
                boxShadow: billing === 'annual' ? '0 1px 2px rgba(15,23,42,0.06)' : 'none',
              }}
            >
              <span>Annual</span>
              <span
                className="px-1.5 py-0.5 rounded text-[11px] font-semibold"
                style={{
                  backgroundColor: 'var(--accent-subtle)',
                  color: 'var(--accent)',
                }}
              >
                Save ~20%
              </span>
            </button>
            <button
              type="button"
              onClick={() => setBilling('monthly')}
              className="px-3.5 py-1.5 rounded-md text-xs sm:text-sm font-medium transition-colors cursor-pointer"
              style={{
                backgroundColor: billing === 'monthly' ? 'var(--bg-canvas)' : 'transparent',
                color: billing === 'monthly' ? 'var(--text-primary)' : 'var(--text-muted)',
                boxShadow: billing === 'monthly' ? '0 1px 2px rgba(15,23,42,0.06)' : 'none',
              }}
            >
              Monthly
            </button>
          </div>
        </section>

        {/* Tier cards */}
        <section className="mt-10 grid grid-cols-1 md:grid-cols-3 gap-5 items-stretch">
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
                  '10 full-text mobilizations per day',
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
              {user ? 'Open reader' : 'Start reading free'}
            </button>
          </div>

          {/* Plus (Recommended) */}
          <div
            className="rounded-xl border-2 p-6 flex flex-col justify-between relative"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--accent)',
              boxShadow: '0 12px 32px -16px rgba(26, 86, 219, 0.28)',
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
                    <Sparkles className="w-3 h-3" />
                    Most popular
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                For everyday RSS readers who want speed and depth.
              </p>

              <div className="mt-5 flex items-baseline gap-1">
                <span className="text-3xl font-semibold tracking-tight tabular-nums">
                  {billing === 'annual' ? '$48' : '$5'}
                </span>
                <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  {billing === 'annual' ? '/ year' : '/ month'}
                </span>
              </div>
              <div className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {billing === 'annual' ? 'Works out to $4/mo · save $12/yr' : 'Billed monthly · cancel anytime'}
              </div>

              <ul className="mt-6 space-y-2.5 text-xs sm:text-[13px]" style={{ color: 'var(--text-secondary)' }}>
                {[
                  'Up to 1,000 feeds',
                  'Unlimited folders & tags',
                  'Full-text FTS5 search across 1-year archive',
                  'Unlimited full-text article mobilizer',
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
                <span className="text-3xl font-semibold tracking-tight tabular-nums">
                  {billing === 'annual' ? '$89' : '$9'}
                </span>
                <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  {billing === 'annual' ? '/ year' : '/ month'}
                </span>
              </div>
              <div className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {billing === 'annual' ? 'Works out to $7.42/mo · save $19/yr' : 'Billed monthly · cancel anytime'}
              </div>

              <ul className="mt-6 space-y-2.5 text-xs sm:text-[13px]" style={{ color: 'var(--text-secondary)' }}>
                {[
                  'Up to 5,000 feeds',
                  'Permanent searchable article archive',
                  'Unlimited automation rules & saved searches',
                  'Priority 5–10 minute feed polling',
                  'Newsletter-to-RSS inbox (coming soon)',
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
                        {billing === 'annual' ? '$48 / yr' : '$5 / mo'}
                      </div>
                    </th>
                    <th className="py-3.5 px-3 text-center w-[18.6%]">
                      <div className="text-sm font-semibold">Pro</div>
                      <div className="text-xs font-normal mt-0.5" style={{ color: 'var(--text-muted)' }}>
                        {billing === 'annual' ? '$89 / yr' : '$9 / mo'}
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

        <footer
          className="mt-16 pt-6 border-t flex flex-col sm:flex-row items-center justify-between gap-3 text-xs"
          style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
        >
          <span>Wellspring Reader — calm, fast RSS for the open web.</span>
          <span>All plans include full OPML import &amp; export.</span>
        </footer>
      </main>
    </div>
  );
};
