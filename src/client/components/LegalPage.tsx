import React from 'react';
import { ArrowLeft, Rss, Shield, FileText } from 'lucide-react';
import type { User } from '../../shared/types';
import type { LegalDoc } from '../utils/router';

interface LegalPageProps {
  doc: LegalDoc;
  user: User | null;
  supportEmail?: string;
  onSelectDoc: (doc: LegalDoc) => void;
  onBack: () => void;
  onOpenPricing: () => void;
  onOpenHelp?: () => void;
}

const EFFECTIVE_DATE = 'December 2026';

export const LegalPage: React.FC<LegalPageProps> = ({
  doc,
  user,
  supportEmail = 'support@wellspring.app',
  onSelectDoc,
  onBack,
  onOpenPricing,
  onOpenHelp,
}) => {
  const isPrivacy = doc === 'privacy';

  return (
    <div
      className="min-h-[100dvh] flex flex-col"
      style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      {/* Top Bar (Twilight Outer Frame) */}
      <header
        className="sticky top-0 z-20 border-b"
        style={{
          backgroundColor: 'var(--shell-frame-bg)',
          borderColor: 'var(--shell-rail-border)',
          color: 'var(--shell-rail-text)',
        }}
      >
        <div className="max-w-4xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-4">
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
              Wellspring Reader
            </span>
          </a>

          <div className="flex items-center gap-2 shrink-0">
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
              <span>{user ? 'Back to reader' : 'Back to home'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Twilight Title Banner */}
      <section
        className="border-b"
        style={{
          backgroundColor: 'var(--shell-frame-bg)',
          backgroundImage: 'var(--shell-frame-bg-image)',
          borderColor: 'var(--shell-rail-border)',
          color: 'var(--shell-rail-text)',
        }}
      >
        <div className="max-w-4xl w-full mx-auto px-5 sm:px-8 py-9 sm:py-11 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div
              className="inline-flex items-center gap-2 text-xs font-mono font-medium uppercase tracking-[0.08em] mb-2"
              style={{ color: 'var(--shell-sidebar-accent)' }}
            >
              {isPrivacy ? <Shield className="w-3.5 h-3.5" /> : <FileText className="w-3.5 h-3.5" />}
              <span>{isPrivacy ? 'Privacy & Data Handling' : 'Service Terms'}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
              {isPrivacy ? 'Privacy Policy' : 'Terms of Service'}
            </h1>
            <p className="mt-1.5 text-xs" style={{ color: 'var(--shell-rail-muted)' }}>
              Effective {EFFECTIVE_DATE}
            </p>
          </div>

          <div
            className="inline-flex p-1 rounded-lg border text-xs font-medium"
            style={{
              backgroundColor: 'var(--shell-rail-hover)',
              borderColor: 'var(--shell-rail-border)',
            }}
          >
            <button
              type="button"
              onClick={() => onSelectDoc('privacy')}
              className="px-3 py-1.5 rounded-md cursor-pointer transition-colors whitespace-nowrap"
              style={{
                backgroundColor: isPrivacy ? 'var(--shell-brand-bg)' : 'transparent',
                color: isPrivacy ? 'var(--shell-brand-text)' : 'var(--shell-rail-muted)',
                fontWeight: isPrivacy ? 600 : 500,
              }}
            >
              Privacy Policy
            </button>
            <button
              type="button"
              onClick={() => onSelectDoc('terms')}
              className="px-3 py-1.5 rounded-md cursor-pointer transition-colors whitespace-nowrap"
              style={{
                backgroundColor: !isPrivacy ? 'var(--shell-brand-bg)' : 'transparent',
                color: !isPrivacy ? 'var(--shell-brand-text)' : 'var(--shell-rail-muted)',
                fontWeight: !isPrivacy ? 600 : 500,
              }}
            >
              Terms of Service
            </button>
          </div>
        </div>
      </section>

      {/* Main Content */}
      <main className="flex-1 max-w-4xl w-full mx-auto px-5 sm:px-8 py-10 sm:py-12">

        {isPrivacy ? (
          <article className="space-y-7 text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            <section className="space-y-2">
              <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
                1. Our privacy commitment
              </h2>
              <p>
                Wellspring Reader is a reader-funded RSS service. We do not sell your personal data, run
                third-party ad networks, or build cross-site tracking profiles.
              </p>
              <p>
                <strong style={{ color: 'var(--text-primary)' }}>
                  We do not track or profile what you read.
                </strong>{' '}
                Beyond syncing your own read, starred, and read-later state so your reader works across
                devices, your reading activity is never recorded in analytics in a form that can be linked
                back to your account — on every plan, including Free. Privacy is not a paid upgrade here,
                and there is no setting you need to find and switch off.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
                2. Information we collect
              </h2>
              <ul className="list-disc pl-5 space-y-1.5">
                <li>
                  <strong style={{ color: 'var(--text-primary)' }}>Account information:</strong> Your email
                  address, display name, hashed password (PBKDF2-SHA256 with a unique per-user salt), and
                  optional public profile details (handle and bio) if you enable a public profile.
                </li>
                <li>
                  <strong style={{ color: 'var(--text-primary)' }}>Reading library &amp; preferences:</strong>{' '}
                  Your subscribed feed URLs, folders, tags, automation rules, saved searches, reading
                  preferences, and read/starred/read-later state.
                </li>
                <li>
                  <strong style={{ color: 'var(--text-primary)' }}>Anonymous engagement counts:</strong>{' '}
                  Per-article and per-feed daily totals — opens, reading time, stars, saves, and outbound
                  clicks — recorded against a rotating anonymous reader key rather than your account. The
                  key is derived from a random salt that we hold only temporarily and never archive, so once
                  it rotates the records cannot be traced to you. These counts power in-app Popular Articles
                  and Site Suggestions, and are only surfaced once enough separate readers are behind them
                  that no individual&rsquo;s reading can be inferred. We never share this data with
                  advertisers.
                </li>
                <li>
                  <strong style={{ color: 'var(--text-primary)' }}>Short-lived diagnostic events:</strong>{' '}
                  The same anonymous events are also kept briefly in raw form for troubleshooting, then
                  automatically deleted after 7 days. Nothing in our analytics database stores your account
                  identifier.
                </li>
                <li>
                  <strong style={{ color: 'var(--text-primary)' }}>Newsletter email:</strong> If you create
                  a newsletter inbox address, we receive and store the newsletters sent to it — sender,
                  subject, and message content — so they can appear as articles in your reader. These are
                  private to your account and are excluded from all community analytics.
                </li>
                <li>
                  <strong style={{ color: 'var(--text-primary)' }}>Support correspondence:</strong> If you
                  email support or open a ticket, we store your messages and our replies so we can help you.
                </li>
                <li>
                  <strong style={{ color: 'var(--text-primary)' }}>Security &amp; sessions:</strong>{' '}
                  HttpOnly session cookies (stored hashed server-side) and short-lived IP rate-limit counters
                  to prevent abuse and credential stuffing.
                </li>
              </ul>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
                3. How we protect you from third-party tracking
              </h2>
              <ul className="list-disc pl-5 space-y-1.5">
                <li>
                  Feed favicons are served through our cookie-free first-party proxy so publisher servers do
                  not receive your session cookies or IP address while browsing your sidebar.
                </li>
                <li>
                  Article HTML is sanitized before rendering to strip executable scripts and unsafe markup.
                </li>
              </ul>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
                4. Infrastructure &amp; sub-processors
              </h2>
              <p>
                Wellspring Reader runs on <strong style={{ color: 'var(--text-primary)' }}>Cloudflare</strong>{' '}
                (Workers, D1, R2, KV, Email Service, and Turnstile). Paid subscriptions, when enabled, are
                processed by <strong style={{ color: 'var(--text-primary)' }}>Stripe</strong>; Wellspring
                never sees or stores your full payment card number.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
                5. Export &amp; permanent account deletion
              </h2>
              <p>
                Your subscriptions belong to you. You can export your complete library as a standard OPML file
                at any time from <strong style={{ color: 'var(--text-primary)' }}>Settings → Data</strong>, and
                permanently delete your account and personal reading data anytime from{' '}
                <strong style={{ color: 'var(--text-primary)' }}>Settings → Account</strong>. Deleting your
                account immediately removes your user record, sessions, subscriptions, folders, tags, rules,
                reading state, newsletter inboxes, and any analytics rows still resolvable to you. Older
                anonymous engagement counts are retained: they contain no account identifier and cannot be
                linked back to you, so they survive only as part of aggregate totals.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
                6. Why we are allowed to process this
              </h2>
              <ul className="list-disc pl-5 space-y-1.5">
                <li>
                  <strong style={{ color: 'var(--text-primary)' }}>Your account, library, and reading
                  state</strong> — necessary to provide the service you signed up for.
                </li>
                <li>
                  <strong style={{ color: 'var(--text-primary)' }}>Anonymous engagement counts and abuse
                  counters</strong> — our legitimate interest in running, securing, and improving a
                  discovery feature, using data that is not linked to you.
                </li>
                <li>
                  We do not rely on consent for behavioural profiling, because we do not do behavioural
                  profiling.
                </li>
              </ul>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
                7. How long we keep things
              </h2>
              <ul className="list-disc pl-5 space-y-1.5">
                <li>Raw diagnostic events: 7 days, then permanently deleted.</li>
                <li>
                  Anonymous engagement counts: retained indefinitely as aggregate totals, with no account
                  identifier.
                </li>
                <li>Sessions: until you sign out or the session expires.</li>
                <li>Account, library, and newsletter content: until you delete your account.</li>
              </ul>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
                8. Contact
              </h2>
              <p>
                Questions or privacy requests? Email us at{' '}
                <a
                  href={`mailto:${supportEmail}`}
                  className="font-medium underline underline-offset-2"
                  style={{ color: 'var(--accent)' }}
                >
                  {supportEmail}
                </a>
                .
              </p>
            </section>
          </article>
        ) : (
          <article className="space-y-7 text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            <section className="space-y-2">
              <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
                1. Using Wellspring Reader
              </h2>
              <p>
                By creating an account or using Wellspring Reader, you agree to these Terms of Service. You
                are responsible for keeping your password and Fever API credentials confidential and for all
                activity under your account.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
                2. Plans &amp; annual billing
              </h2>
              <p>
                Wellspring Reader offers a Free tier and paid annual plans (Plus at $48/year and Pro at
                $89/year). Paid subscriptions renew annually unless canceled before the renewal date. If a
                paid plan expires or is canceled, your account reverts to the Free plan limits without
                deleting your existing subscriptions.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
                3. Feed content &amp; publisher rights
              </h2>
              <p>
                RSS, Atom, and JSON feeds you subscribe to are published by independent third-party sites.
                Wellspring Reader fetches and formats feeds solely as your personal reading tool and does not
                claim ownership over publisher content. You are responsible for ensuring your use of fetched
                content respects publisher rights.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
                4. Acceptable use
              </h2>
              <p>You agree not to:</p>
              <ul className="list-disc pl-5 space-y-1.5">
                <li>
                  Use Wellspring Reader to probe private networks, internal hosts, or non-public endpoints.
                </li>
                <li>
                  Abuse feed refreshing, full-text extraction, or API endpoints to overload third-party
                  publishers or our infrastructure.
                </li>
                <li>
                  Automate bulk account creation or attempt to bypass plan caps or rate limits.
                </li>
              </ul>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
                5. Availability &amp; liability
              </h2>
              <p>
                We work hard to keep Wellspring Reader fast and reliable, but the service is provided “as is”
                without warranty of uninterrupted availability. To the fullest extent permitted by law, our
                total liability for any claim arising out of the service is limited to the amount you paid us
                in the 12 months preceding the claim.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
                6. Termination &amp; contact
              </h2>
              <p>
                You may delete your account at any time from Settings. We may suspend or terminate accounts
                that violate these terms or threaten service stability. For questions, contact{' '}
                <a
                  href={`mailto:${supportEmail}`}
                  className="font-medium underline underline-offset-2"
                  style={{ color: 'var(--accent)' }}
                >
                  {supportEmail}
                </a>
                .
              </p>
            </section>
          </article>
        )}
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
        <div className="max-w-4xl mx-auto px-5 sm:px-8 flex flex-col sm:flex-row items-center justify-between gap-3">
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
                e.preventDefault();
                onSelectDoc('privacy');
              }}
              className="hover:underline"
            >
              Privacy
            </a>
            <a
              href="/terms"
              onClick={(e) => {
                e.preventDefault();
                onSelectDoc('terms');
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
