import React, { useState } from 'react';
import { Rss, Keyboard, Layers, Sparkles, ArrowRight } from 'lucide-react';
import type { User } from '../../shared/types';
import { api } from '../api';

interface AuthScreenProps {
  initialMode?: 'login' | 'register';
  onAuthenticated: (user: User) => void;
  onOpenPricing: () => void;
  onOpenHome?: () => void;
  onModeChange?: (mode: 'login' | 'register') => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  initialMode = 'login',
  onAuthenticated,
  onOpenPricing,
  onOpenHome,
  onModeChange,
}) => {
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res =
        mode === 'login'
          ? await api.login(email, password)
          : await api.register(email, username, password);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="min-h-screen flex flex-col lg:flex-row"
      style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      {/* Left editorial value panel */}
      <div
        className="lg:w-[48%] p-8 lg:p-14 flex flex-col justify-between border-b lg:border-b-0 lg:border-r"
        style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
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
            className="flex items-center gap-2.5"
          >
            <div
              className="w-8 h-8 rounded-md flex items-center justify-center text-white"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <Rss className="w-[18px] h-[18px]" />
            </div>
            <span className="font-semibold text-base tracking-tight">Wellspring Reader</span>
          </a>
          <div className="flex items-center gap-1">
            {onOpenHome && (
              <a
                href="/"
                onClick={(e) => {
                  e.preventDefault();
                  onOpenHome();
                }}
                className="text-xs font-medium px-2.5 py-1.5 rounded-md hover:bg-[var(--bg-hover)] transition-colors"
                style={{ color: 'var(--text-secondary)' }}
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
              className="text-xs font-medium px-2.5 py-1.5 rounded-md hover:bg-[var(--bg-hover)] transition-colors"
              style={{ color: 'var(--text-secondary)' }}
            >
              Pricing
            </a>
          </div>
        </div>

        <div className="my-12 max-w-md">
          <h1 className="text-3xl lg:text-4xl font-semibold tracking-tight leading-tight">
            Read the open web at keyboard speed.
          </h1>
          <p className="mt-4 text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            A calm, high-density RSS reader with five reading layouts and
            muscle-memory keyboard workflow, backed by Cloudflare Workers and D1.
          </p>

          <div className="mt-8 space-y-4">
            <div className="flex items-start gap-3">
              <Layers className="w-4 h-4 mt-0.5 shrink-0" style={{ color: 'var(--accent)' }} />
              <div>
                <div className="text-sm font-medium">All five layouts, remembered per feed</div>
                <div className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Switch instantly between List
                  <span className="hidden md:inline"> (<kbd>1</kbd>)</span>, Expanded
                  <span className="hidden md:inline"> (<kbd>2</kbd>)</span>, Column
                  <span className="hidden md:inline"> (<kbd>3</kbd>)</span>, Card
                  <span className="hidden md:inline"> (<kbd>4</kbd>)</span>, and Magazine
                  <span className="hidden md:inline"> (<kbd>5</kbd>)</span>.
                </div>
              </div>
            </div>
            <div className="hidden md:flex items-start gap-3">
              <Keyboard className="w-4 h-4 mt-0.5 shrink-0" style={{ color: 'var(--accent)' }} />
              <div>
                <div className="text-sm font-medium">Full keyboard workflow</div>
                <div className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Navigate with <kbd>j</kbd>/<kbd>k</kbd>/<kbd>Space</kbd>, load full text with <kbd>w</kbd>,
                  jump anywhere with <kbd>.</kbd> Quick Access or <kbd>g</kbd> chords.
                </div>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Sparkles className="w-4 h-4 mt-0.5 shrink-0" style={{ color: 'var(--accent)' }} />
              <div>
                <div className="text-sm font-medium">Rules, OPML, tags &amp; scheduled refresh</div>
                <div className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Auto-tag, auto-star, or mute noisy keywords while Cloudflare Cron keeps your feeds fresh.
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="hidden md:block text-xs" style={{ color: 'var(--text-muted)' }}>
          Press <kbd>?</kbd> anytime after signing in to open the full shortcuts guide.
        </div>
      </div>

      {/* Right auth form */}
      <div className="flex-1 flex items-center justify-center p-8">
        <div className="w-full max-w-sm">
          <div className="mb-6">
            <h2 className="text-xl font-semibold tracking-tight">
              {mode === 'login' ? 'Sign in to Wellspring Reader' : 'Create your account'}
            </h2>
            <p className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
              {mode === 'login'
                ? 'Welcome back. Pick up right where you left off.'
                : 'Your feeds, folders, tags, and rules sync to your account.'}
            </p>
          </div>

          <div
            className="grid grid-cols-2 p-1 rounded-lg mb-6 border"
            style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
          >
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
                onModeChange?.('login');
              }}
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
              onClick={() => {
                setMode('register');
                setError(null);
                onModeChange?.('register');
              }}
              className="py-1.5 text-sm font-medium rounded-md transition-colors cursor-pointer"
              style={{
                backgroundColor: mode === 'register' ? 'var(--bg-canvas)' : 'transparent',
                color: mode === 'register' ? 'var(--text-primary)' : 'var(--text-muted)',
              }}
            >
              Create account
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                  Display name
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={40}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Alex"
                  className="w-full px-3 py-2 text-sm rounded-md border outline-none focus:ring-2"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                Email address
              </label>
              <input
                type="email"
                required
                autoFocus
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full px-3 py-2 text-sm rounded-md border outline-none focus:ring-2"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                Password
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'register' ? 'At least 8 characters' : 'Your password'}
                className="w-full px-3 py-2 text-sm rounded-md border outline-none focus:ring-2"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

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
              disabled={loading}
              className="w-full py-2.5 px-4 rounded-md text-sm font-medium text-white flex items-center justify-center gap-2 transition-opacity disabled:opacity-60 cursor-pointer"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <span>{loading ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}</span>
              {!loading && <ArrowRight className="w-4 h-4" />}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
