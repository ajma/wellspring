import React, { useEffect, useState } from 'react';
import { Rss, Keyboard, Layers, Sparkles, ArrowRight, CheckCircle2, ArrowLeft } from 'lucide-react';
import type { User } from '../../shared/types';
import type { AuthPathMode, LegalDoc } from '../utils/router';
import { api } from '../api';
import { TurnstileWidget } from './TurnstileWidget';

interface AuthScreenProps {
  initialMode?: AuthPathMode;
  onAuthenticated: (user: User) => void;
  onOpenPricing: () => void;
  onOpenHome?: () => void;
  onOpenLegal?: (doc: LegalDoc) => void;
  onModeChange?: (mode: AuthPathMode) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  initialMode = 'login',
  onAuthenticated,
  onOpenPricing,
  onOpenHome,
  onOpenLegal,
  onModeChange,
}) => {
  const [mode, setMode] = useState<AuthPathMode>(initialMode);
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resetToken, setResetToken] = useState(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('token') || '';
  });
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [publicSignupsEnabled, setPublicSignupsEnabled] = useState(true);
  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetNonce, setTurnstileResetNonce] = useState(0);

  useEffect(() => {
    let active = true;
    void api
      .authConfig()
      .then((cfg) => {
        if (!active) return;
        setPublicSignupsEnabled(cfg.publicSignupsEnabled);
        setTurnstileSiteKey(cfg.turnstileSiteKey);
      })
      .catch(() => {
        // Default to open signups without Turnstile if config probe fails
      });
    return () => {
      active = false;
    };
  }, []);

  const switchMode = (nextMode: AuthPathMode) => {
    setMode(nextMode);
    setError(null);
    setInfoMessage(null);
    onModeChange?.(nextMode);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);

    if (mode === 'forgot') {
      setLoading(true);
      try {
        const res = await api.forgotPassword(email);
        setInfoMessage(res.message);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to send password reset email.');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (mode === 'reset') {
      if (!resetToken.trim()) {
        setError('This reset link is missing its token. Request a new password reset email.');
        return;
      }
      if (password.length < 8) {
        setError('Password must be at least 8 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('New passwords do not match.');
        return;
      }
      setLoading(true);
      try {
        const res = await api.resetPassword(resetToken.trim(), password);
        onAuthenticated(res.user);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to reset password.');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (mode === 'register') {
      if (!publicSignupsEnabled) {
        setError('New account registrations are currently paused.');
        return;
      }
      if (turnstileSiteKey && !turnstileToken) {
        setError('Please complete the verification check before creating your account.');
        return;
      }
    }

    setLoading(true);
    try {
      const res =
        mode === 'login'
          ? await api.login(email, password)
          : await api.register(email, username, password, turnstileToken);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
      if (mode === 'register' && turnstileSiteKey) {
        setTurnstileResetNonce((n) => n + 1);
      }
    } finally {
      setLoading(false);
    }
  };

  const heading =
    mode === 'login'
      ? 'Sign in to Wellspring Reader'
      : mode === 'register'
      ? 'Create your account'
      : mode === 'forgot'
      ? 'Reset your password'
      : 'Choose a new password';

  const subtitle =
    mode === 'login'
      ? 'Welcome back. Pick up right where you left off.'
      : mode === 'register'
      ? 'Your feeds, folders, tags, and rules sync to your account.'
      : mode === 'forgot'
      ? "Enter your account email and we'll send you a single-use reset link."
      : 'Enter a new password (at least 8 characters) to sign back in.';

  const twilightKbdStyle: React.CSSProperties = {
    backgroundColor: 'var(--shell-rail-active)',
    borderColor: 'var(--shell-rail-border)',
    color: 'var(--shell-rail-text)',
  };

  return (
    <div
      className="min-h-[100dvh] flex flex-col lg:flex-row"
      style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      {/* Left editorial value panel (Twilight Outer Frame) */}
      <div
        className="lg:w-[48%] p-8 lg:p-14 flex flex-col justify-between border-b lg:border-b-0 lg:border-r"
        style={{
          backgroundColor: 'var(--shell-frame-bg)',
          backgroundImage: 'var(--shell-frame-bg-image)',
          borderColor: 'var(--shell-rail-border)',
          color: 'var(--shell-rail-text)',
        }}
      >
        <div className="flex items-center justify-between gap-4">
          <a
            href="/"
            onClick={(e) => {
              if (onOpenHome) {
                e.preventDefault();
                onOpenHome();
              }
            }}
            className="flex items-center gap-2.5 whitespace-nowrap"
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
            <span className="font-semibold text-base tracking-tight">Wellspring Reader</span>
          </a>
          <div className="flex items-center gap-1 shrink-0">
            {onOpenHome && (
              <a
                href="/"
                onClick={(e) => {
                  e.preventDefault();
                  onOpenHome();
                }}
                className="touch-action-btn text-xs font-medium px-2.5 py-1.5 rounded-lg hover:bg-[var(--shell-rail-hover)] transition-colors whitespace-nowrap"
                style={{ color: 'var(--shell-rail-muted)' }}
              >
                Home
              </a>
            )}
            <a
              href="/pricing"
              onClick={(e) => {
                e.preventDefault();
                onOpenPricing();
              }}
              className="touch-action-btn text-xs font-medium px-2.5 py-1.5 rounded-lg hover:bg-[var(--shell-rail-hover)] transition-colors whitespace-nowrap"
              style={{ color: 'var(--shell-rail-muted)' }}
            >
              Pricing
            </a>
          </div>
        </div>

        <div className="my-12 max-w-md">
          <h1 className="text-3xl lg:text-4xl font-semibold tracking-tight leading-tight">
            Read the open web at keyboard speed.
          </h1>
          <p className="mt-4 text-sm leading-relaxed" style={{ color: 'var(--shell-rail-muted)' }}>
            A calm, high-density RSS reader with five reading layouts, keyboard triage, and
            two-way sync across your devices.
          </p>

          <div className="mt-8 space-y-4">
            <div className="flex items-start gap-3">
              <Layers
                className="w-4 h-4 mt-0.5 shrink-0"
                style={{ color: 'var(--shell-sidebar-accent)' }}
              />
              <div>
                <div className="text-sm font-medium">All five layouts, remembered per feed</div>
                <div className="text-xs mt-0.5" style={{ color: 'var(--shell-rail-muted)' }}>
                  Switch instantly between List
                  <span className="hidden md:inline"> (<kbd style={twilightKbdStyle}>1</kbd>)</span>, Expanded
                  <span className="hidden md:inline"> (<kbd style={twilightKbdStyle}>2</kbd>)</span>, Column
                  <span className="hidden md:inline"> (<kbd style={twilightKbdStyle}>3</kbd>)</span>, Card
                  <span className="hidden md:inline"> (<kbd style={twilightKbdStyle}>4</kbd>)</span>, and Magazine
                  <span className="hidden md:inline"> (<kbd style={twilightKbdStyle}>5</kbd>)</span>.
                </div>
              </div>
            </div>
            <div className="hidden md:flex items-start gap-3">
              <Keyboard
                className="w-4 h-4 mt-0.5 shrink-0"
                style={{ color: 'var(--shell-sidebar-accent)' }}
              />
              <div>
                <div className="text-sm font-medium">Full keyboard workflow</div>
                <div className="text-xs mt-0.5" style={{ color: 'var(--shell-rail-muted)' }}>
                  Navigate with <kbd style={twilightKbdStyle}>j</kbd>/<kbd style={twilightKbdStyle}>k</kbd>/<kbd style={twilightKbdStyle}>Space</kbd>,
                  load full text with <kbd style={twilightKbdStyle}>w</kbd>, jump anywhere with{' '}
                  <kbd style={twilightKbdStyle}>.</kbd> Quick Access or <kbd style={twilightKbdStyle}>g</kbd> chords.
                </div>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Sparkles
                className="w-4 h-4 mt-0.5 shrink-0"
                style={{ color: 'var(--shell-sidebar-accent)' }}
              />
              <div>
                <div className="text-sm font-medium">Rules, OPML, tags &amp; automatic refresh</div>
                <div className="text-xs mt-0.5" style={{ color: 'var(--shell-rail-muted)' }}>
                  Auto-tag, auto-star, or mute noisy keywords while automatic background polling keeps
                  your feeds fresh.
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="hidden md:block text-xs" style={{ color: 'var(--shell-rail-muted)' }}>
          Press <kbd style={twilightKbdStyle}>?</kbd> anytime after signing in to open the full shortcuts guide.
        </div>
      </div>

      {/* Right auth form */}
      <div className="flex-1 flex items-center justify-center p-8">
        <div className="w-full max-w-sm">
          <div className="mb-6">
            <h2 className="text-xl font-semibold tracking-tight">{heading}</h2>
            <p className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
              {subtitle}
            </p>
          </div>

          {(mode === 'login' || mode === 'register') && (
            <div
              className="grid grid-cols-2 p-1 rounded-lg mb-6 border"
              style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
            >
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="py-1.5 text-sm font-medium rounded-md transition-colors cursor-pointer"
                style={{
                  backgroundColor: mode === 'login' ? 'var(--bg-canvas)' : 'transparent',
                  color: mode === 'login' ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => switchMode('register')}
                className="py-1.5 text-sm font-medium rounded-md transition-colors cursor-pointer"
                style={{
                  backgroundColor: mode === 'register' ? 'var(--bg-canvas)' : 'transparent',
                  color: mode === 'register' ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                Create account
              </button>
            </div>
          )}

          {mode === 'register' && !publicSignupsEnabled && (
            <div
              className="mb-4 text-xs px-3 py-2.5 rounded-md border leading-relaxed"
              style={{
                color: 'var(--text-secondary)',
                borderColor: 'var(--border-strong)',
                backgroundColor: 'var(--bg-chrome)',
              }}
            >
              New account registrations are currently paused. Existing accounts can still sign in.
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                  Display name
                </label>
                <input
                  type="text"
                  required
                  disabled={!publicSignupsEnabled}
                  minLength={2}
                  maxLength={40}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Alex"
                  className="w-full px-3 py-2 text-sm rounded-md border outline-none focus:ring-2 disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
            )}

            {(mode === 'login' || mode === 'register' || mode === 'forgot') && (
              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                  Email address
                </label>
                <input
                  type="email"
                  required
                  autoFocus
                  disabled={mode === 'register' && !publicSignupsEnabled}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full px-3 py-2 text-sm rounded-md border outline-none focus:ring-2 disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
            )}

            {mode === 'reset' && !resetToken && (
              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                  Reset token
                </label>
                <input
                  type="text"
                  required
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  placeholder="Paste reset token from your email"
                  className="w-full px-3 py-2 text-sm rounded-md border outline-none focus:ring-2 font-mono"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
            )}

            {(mode === 'login' || mode === 'register' || mode === 'reset') && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    {mode === 'reset' ? 'New password' : 'Password'}
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => switchMode('forgot')}
                      className="text-xs hover:underline cursor-pointer"
                      style={{ color: 'var(--accent)' }}
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <input
                  type="password"
                  required
                  minLength={8}
                  disabled={mode === 'register' && !publicSignupsEnabled}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'login' ? 'Your password' : 'At least 8 characters'}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  className="w-full px-3 py-2 text-sm rounded-md border outline-none focus:ring-2 disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
            )}

            {mode === 'reset' && (
              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                  Confirm new password
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter your new password"
                  autoComplete="new-password"
                  className="w-full px-3 py-2 text-sm rounded-md border outline-none focus:ring-2"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
            )}

            {mode === 'register' && publicSignupsEnabled && turnstileSiteKey && (
              <TurnstileWidget
                siteKey={turnstileSiteKey}
                action="signup"
                resetNonce={turnstileResetNonce}
                onTokenChange={setTurnstileToken}
              />
            )}

            {infoMessage && (
              <div
                className="text-xs px-3 py-2.5 rounded-md border flex items-start gap-2 leading-relaxed"
                style={{
                  color: 'var(--accent)',
                  borderColor: 'var(--accent)',
                  backgroundColor: 'var(--accent-subtle)',
                }}
              >
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{infoMessage}</span>
              </div>
            )}

            {error && (
              <div
                className="text-xs px-3 py-2 rounded-md border"
                style={{
                  color: 'var(--danger)',
                  borderColor: 'var(--danger)',
                  backgroundColor: 'rgba(220, 38, 38, 0.06)',
                }}
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading || (mode === 'register' && !publicSignupsEnabled)}
              className="w-full py-2.5 px-4 rounded-md text-sm font-medium text-white flex items-center justify-center gap-2 transition-opacity disabled:opacity-60 cursor-pointer"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <span>
                {loading
                  ? 'Please wait…'
                  : mode === 'login'
                  ? 'Sign in'
                  : mode === 'register'
                  ? 'Create account'
                  : mode === 'forgot'
                  ? 'Send reset link'
                  : 'Update password & sign in'}
              </span>
              {!loading && <ArrowRight className="w-4 h-4" />}
            </button>

            {(mode === 'forgot' || mode === 'reset') && (
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="w-full py-2 text-xs font-medium inline-flex items-center justify-center gap-1.5 hover:underline cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to sign in</span>
              </button>
            )}

            {mode === 'register' && (
              <p className="text-[11px] text-center leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                By creating an account, you agree to our{' '}
                <a
                  href="/terms"
                  onClick={(e) => {
                    if (onOpenLegal) {
                      e.preventDefault();
                      onOpenLegal('terms');
                    }
                  }}
                  className="underline underline-offset-2 hover:text-[var(--text-primary)]"
                >
                  Terms
                </a>{' '}
                and{' '}
                <a
                  href="/privacy"
                  onClick={(e) => {
                    if (onOpenLegal) {
                      e.preventDefault();
                      onOpenLegal('privacy');
                    }
                  }}
                  className="underline underline-offset-2 hover:text-[var(--text-primary)]"
                >
                  Privacy Policy
                </a>
                .
              </p>
            )}
          </form>
        </div>
      </div>
    </div>
  );
};
