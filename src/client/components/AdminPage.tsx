import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Database,
  FileText,
  KeyRound,
  Loader2,
  Play,
  RefreshCw,
  Rss,
  Search,
  Shield,
  ShieldAlert,
  Trash2,
  Users,
} from 'lucide-react';
import type { AdminOverview, AdminUserRow } from '../../shared/admin';
import type { PlanTier, User } from '../../shared/types';
import { api } from '../api';
import { formatRelativeTime } from '../utils/format';

interface AdminPageProps {
  user: User;
  onBackToReader: () => void;
  onSelfUserUpdated: () => Promise<void>;
  onToast: (message: string) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatDate(ts: number): string {
  return new Date(ts).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export const AdminPage: React.FC<AdminPageProps> = ({
  user,
  onBackToReader,
  onSelfUserUpdated,
  onToast,
}) => {
  const [tab, setTab] = useState<'overview' | 'users' | 'feeds'>('overview');
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [userQuery, setUserQuery] = useState('');
  const [planFilter, setPlanFilter] = useState<string>('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    if (!user.isAdmin) return;
    setLoadingOverview(true);
    setError(null);
    try {
      const data = await api.getAdminOverview();
      setOverview(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load admin overview.');
    } finally {
      setLoadingOverview(false);
    }
  }, [user.isAdmin]);

  const loadUsers = useCallback(
    async (q = userQuery, plan = planFilter) => {
      if (!user.isAdmin) return;
      setLoadingUsers(true);
      try {
        const res = await api.getAdminUsers({ q: q.trim() || undefined, plan: plan || undefined });
        setUsers(res.users);
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Failed to load users');
      } finally {
        setLoadingUsers(false);
      }
    },
    [user.isAdmin, userQuery, planFilter, onToast]
  );

  useEffect(() => {
    if (!user.isAdmin) return;
    void loadOverview();
  }, [user.isAdmin, loadOverview]);

  useEffect(() => {
    if (!user.isAdmin || tab !== 'users') return;
    const timer = window.setTimeout(() => {
      void loadUsers(userQuery, planFilter);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [user.isAdmin, tab, userQuery, planFilter, loadUsers]);

  const handleChangePlan = async (target: AdminUserRow, nextPlan: PlanTier) => {
    if (target.plan === nextPlan) return;
    setBusyAction(`plan:${target.id}`);
    try {
      await api.updateAdminUser(target.id, { plan: nextPlan });
      setUsers((prev) => prev.map((u) => (u.id === target.id ? { ...u, plan: nextPlan } : u)));
      onToast(`Updated ${target.email} to ${nextPlan.toUpperCase()}`);
      if (target.id === user.id) {
        await onSelfUserUpdated();
      }
      void loadOverview();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update plan');
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleAdmin = async (target: AdminUserRow) => {
    if (target.id === user.id) return;
    const next = !target.isAdmin;
    if (!confirm(`${next ? 'Grant' : 'Revoke'} admin access for ${target.email}?`)) return;
    setBusyAction(`admin:${target.id}`);
    try {
      await api.updateAdminUser(target.id, { isAdmin: next });
      setUsers((prev) => prev.map((u) => (u.id === target.id ? { ...u, isAdmin: next } : u)));
      onToast(`${next ? 'Granted' : 'Revoked'} admin for ${target.email}`);
      void loadOverview();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update admin status');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRevokeSessions = async (target: AdminUserRow) => {
    if (!confirm(`Sign out all active sessions for ${target.email}?`)) return;
    setBusyAction(`sessions:${target.id}`);
    try {
      await api.revokeAdminUserSessions(target.id);
      setUsers((prev) => prev.map((u) => (u.id === target.id ? { ...u, activeSessions: 0 } : u)));
      onToast(`Revoked sessions for ${target.email}`);
      void loadOverview();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to revoke sessions');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteUser = async (target: AdminUserRow) => {
    if (target.id === user.id) return;
    if (
      !confirm(
        `Permanently delete user "${target.email}" and all of their subscriptions, folders, tags, and rules?`
      )
    ) {
      return;
    }
    setBusyAction(`delete:${target.id}`);
    try {
      await api.deleteAdminUser(target.id);
      setUsers((prev) => prev.filter((u) => u.id !== target.id));
      onToast(`Deleted ${target.email}`);
      void loadOverview();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to delete user');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRefreshFeed = async (feedId: string) => {
    setBusyAction(`feed:${feedId}`);
    try {
      const res = await api.adminRefreshFeed(feedId);
      if (res.result.error) {
        onToast(`${res.result.title}: ${res.result.error}`);
      } else {
        onToast(`Refreshed ${res.result.title} (+${res.result.newArticlesCount} new)`);
      }
      void loadOverview();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Feed refresh failed');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunCron = async () => {
    setBusyAction('cron');
    try {
      await api.adminRunCron();
      onToast('Cron feed batch & session cleanup completed');
      void loadOverview();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Cron run failed');
    } finally {
      setBusyAction(null);
    }
  };

  const handlePruneSessions = async () => {
    setBusyAction('prune-sessions');
    try {
      await api.adminPruneSessions();
      onToast('Expired sessions & stale daily counters pruned');
      void loadOverview();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Cleanup failed');
    } finally {
      setBusyAction(null);
    }
  };

  if (!user.isAdmin) {
    return (
      <div
        className="min-h-screen flex items-center justify-center p-6"
        style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
      >
        <div
          className="max-w-sm w-full rounded-xl border p-6 text-center space-y-3"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
        >
          <ShieldAlert className="w-10 h-10 mx-auto" style={{ color: 'var(--danger)' }} />
          <h1 className="text-base font-semibold">Admin access required</h1>
          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            This account ({user.email}) does not have administrator permissions.
          </p>
          <button
            type="button"
            onClick={onBackToReader}
            className="mt-2 px-4 py-2 rounded-md text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to reader</span>
          </button>
        </div>
      </div>
    );
  }

  // Approximate total SQLite disk usage (~1.25x raw text for indexes + FTS5)
  const estSqliteBytes = overview ? Math.round(overview.articles.textBytes * 1.25) : 0;
  const paidCapPct = Math.min(100, (estSqliteBytes / (10 * 1024 * 1024 * 1024)) * 100);

  return (
    <div
      className="min-h-screen overflow-y-auto"
      style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      {/* Header */}
      <header
        className="sticky top-0 z-20 border-b backdrop-blur-md"
        style={{
          backgroundColor: 'color-mix(in srgb, var(--bg-canvas) 90%, transparent)',
          borderColor: 'var(--border)',
        }}
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-7 h-7 rounded-md flex items-center justify-center text-white shrink-0"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <Shield className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="font-semibold text-sm sm:text-[15px] tracking-tight truncate">
                Wellspring Admin
              </div>
              <div className="text-[11px] truncate hidden sm:block" style={{ color: 'var(--text-muted)' }}>
                Signed in as {user.email}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                void loadOverview();
                if (tab === 'users') void loadUsers();
              }}
              disabled={loadingOverview}
              className="touch-icon-btn p-2 sm:px-2.5 sm:py-1.5 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-50"
              style={{ borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }}
              title="Refresh stats"
            >
              <RefreshCw className={`w-4 h-4 ${loadingOverview ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            <button
              type="button"
              onClick={onBackToReader}
              className="touch-action-btn px-3 py-1.5 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--bg-hover)] cursor-pointer"
              style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Reader</span>
            </button>
          </div>
        </div>

        {/* Navigation tabs */}
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex items-center gap-5 border-t text-xs font-medium" style={{ borderColor: 'var(--border)' }}>
          {(
            [
              { id: 'overview', label: 'Overview', Icon: Database },
              { id: 'users', label: 'Users', Icon: Users, count: overview?.users.total },
              {
                id: 'feeds',
                label: 'Feed Health',
                Icon: Rss,
                count: overview?.feeds.failing,
                alert: Boolean(overview && overview.feeds.failing > 0),
              },
            ] as const
          ).map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className="py-2.5 border-b-2 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                style={{
                  borderColor: active ? 'var(--accent)' : 'transparent',
                  color: active ? 'var(--accent)' : 'var(--text-muted)',
                }}
              >
                <item.Icon className="w-4 h-4" />
                <span>{item.label}</span>
                {'count' in item && typeof item.count === 'number' && (
                  <span
                    className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold tabular-nums"
                    style={{
                      backgroundColor:
                        'alert' in item && item.alert
                          ? 'rgba(220, 38, 38, 0.12)'
                          : 'var(--bg-chrome)',
                      color:
                        'alert' in item && item.alert ? 'var(--danger)' : 'var(--text-muted)',
                    }}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {error && (
          <div
            className="px-4 py-3 rounded-lg border text-xs"
            style={{
              borderColor: 'var(--danger)',
              color: 'var(--danger)',
              backgroundColor: 'rgba(220, 38, 38, 0.06)',
            }}
          >
            {error}
          </div>
        )}

        {/* OVERVIEW TAB */}
        {tab === 'overview' && (
          <>
            {loadingOverview && !overview ? (
              <div className="py-20 flex items-center justify-center gap-2 text-sm" style={{ color: 'var(--text-muted)' }}>
                <Loader2 className="w-4 h-4 animate-spin" />
                Loading site metrics…
              </div>
            ) : (
              overview && (
                <>
                  {/* KPI Cards */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {/* Users */}
                    <div
                      className="rounded-xl border p-4 space-y-2"
                      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
                    >
                      <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
                        <span>Total Users</span>
                        <Users className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                      </div>
                      <div className="text-2xl font-semibold tabular-nums">
                        {overview.users.total.toLocaleString()}
                      </div>
                      <div className="flex flex-wrap gap-x-2.5 gap-y-1 text-[11px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                        <span>Free: {overview.users.byPlan.free}</span>
                        <span>Plus: {overview.users.byPlan.plus}</span>
                        <span>Pro: {overview.users.byPlan.pro}</span>
                      </div>
                      <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                        +{overview.users.signups7d} (7d) · +{overview.users.signups30d} (30d) · {overview.users.activeSessions} active sessions
                      </div>
                    </div>

                    {/* Feeds */}
                    <div
                      className="rounded-xl border p-4 space-y-2"
                      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
                    >
                      <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
                        <span>Feeds</span>
                        <Rss className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                      </div>
                      <div className="text-2xl font-semibold tabular-nums">
                        {overview.feeds.total.toLocaleString()}
                      </div>
                      <div className="flex flex-wrap gap-x-2.5 gap-y-1 text-[11px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                        <span>Subscribed: {overview.feeds.subscribed}</span>
                        <span style={{ color: overview.feeds.failing > 0 ? 'var(--danger)' : undefined }}>
                          Failing: {overview.feeds.failing}
                        </span>
                      </div>
                      <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                        Unfetched: {overview.feeds.unfetched} · Orphan: {overview.feeds.unsubscribed}
                      </div>
                    </div>

                    {/* Articles */}
                    <div
                      className="rounded-xl border p-4 space-y-2"
                      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
                    >
                      <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
                        <span>Articles</span>
                        <FileText className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                      </div>
                      <div className="text-2xl font-semibold tabular-nums">
                        {overview.articles.total.toLocaleString()}
                      </div>
                      <div className="flex flex-wrap gap-x-2.5 gap-y-1 text-[11px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                        <span>+{overview.articles.last24h.toLocaleString()} (24h)</span>
                        <span>+{overview.articles.last7d.toLocaleString()} (7d)</span>
                      </div>
                      <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                        Mobilized cached: {overview.articles.mobilized.toLocaleString()} · Today: {overview.articles.mobilizationsToday}
                      </div>
                    </div>

                    {/* Storage */}
                    <div
                      className="rounded-xl border p-4 space-y-2"
                      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
                    >
                      <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
                        <span>Est. D1 Storage</span>
                        <Database className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                      </div>
                      <div className="text-2xl font-semibold tabular-nums">
                        {formatBytes(estSqliteBytes)}
                      </div>
                      <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                        Raw text: {formatBytes(overview.articles.textBytes)} ({paidCapPct.toFixed(2)}% of 10 GB)
                      </div>
                      <div className="h-1.5 w-full rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-chrome)' }}>
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.max(1, paidCapPct)}%`,
                            backgroundColor: paidCapPct > 80 ? 'var(--danger)' : 'var(--accent)',
                          }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Table Row Counts + Maintenance Actions */}
                  <div
                    className="rounded-xl border p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                    style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
                  >
                    <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs tabular-nums">
                      <div>
                        <span style={{ color: 'var(--text-muted)' }}>Subscriptions: </span>
                        <span className="font-semibold">{overview.tables.subscriptions.toLocaleString()}</span>
                      </div>
                      <div>
                        <span style={{ color: 'var(--text-muted)' }}>Folders: </span>
                        <span className="font-semibold">{overview.tables.folders.toLocaleString()}</span>
                      </div>
                      <div>
                        <span style={{ color: 'var(--text-muted)' }}>Tags: </span>
                        <span className="font-semibold">{overview.tables.tags.toLocaleString()}</span>
                      </div>
                      <div>
                        <span style={{ color: 'var(--text-muted)' }}>Rules: </span>
                        <span className="font-semibold">{overview.tables.rules.toLocaleString()}</span>
                      </div>
                      <div>
                        <span style={{ color: 'var(--text-muted)' }}>User States: </span>
                        <span className="font-semibold">{overview.tables.userArticles.toLocaleString()}</span>
                      </div>
                      <div>
                        <span style={{ color: 'var(--text-muted)' }}>Tagged Links: </span>
                        <span className="font-semibold">{overview.tables.articleTags.toLocaleString()}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => void handleRunCron()}
                        className="touch-action-btn px-3 py-1.5 rounded-md text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        style={{ backgroundColor: 'var(--accent)' }}
                      >
                        {busyAction === 'cron' ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Play className="w-4 h-4" />
                        )}
                        <span>Run cron batch</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => void handlePruneSessions()}
                        className="touch-action-btn px-3 py-1.5 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-60"
                        style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
                      >
                        {busyAction === 'prune-sessions' ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <KeyRound className="w-4 h-4" />
                        )}
                        <span>Prune sessions</span>
                      </button>
                    </div>
                  </div>

                  {/* Top Feeds Tables */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                    {/* Largest by Storage */}
                    <div
                      className="rounded-xl border overflow-hidden"
                      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
                    >
                      <div
                        className="px-4 py-3 border-b text-xs font-semibold"
                        style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
                      >
                        Largest Feeds by Storage
                      </div>
                      <div className="divide-y" style={{ borderColor: 'var(--border)' }}>
                        {overview.topFeedsByStorage.map((f) => (
                          <div key={f.id} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
                            <div className="min-w-0">
                              <div className="font-medium truncate">{f.title}</div>
                              <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                                {f.articleCount.toLocaleString()} articles · {f.subscriberCount} sub{f.subscriberCount === 1 ? '' : 's'}
                              </div>
                            </div>
                            <span className="font-semibold tabular-nums shrink-0">
                              {formatBytes(f.textBytes)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Most Subscribed */}
                    <div
                      className="rounded-xl border overflow-hidden"
                      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
                    >
                      <div
                        className="px-4 py-3 border-b text-xs font-semibold"
                        style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
                      >
                        Most Subscribed Feeds
                      </div>
                      <div className="divide-y" style={{ borderColor: 'var(--border)' }}>
                        {overview.topFeedsBySubscribers.map((f) => (
                          <div key={f.id} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
                            <div className="min-w-0">
                              <div className="font-medium truncate">{f.title}</div>
                              <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                                {f.url}
                              </div>
                            </div>
                            <div className="text-right shrink-0 tabular-nums">
                              <div className="font-semibold">{f.subscriberCount} sub{f.subscriberCount === 1 ? '' : 's'}</div>
                              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                {f.articleCount} items
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </>
              )
            )}
          </>
        )}

        {/* USERS TAB */}
        {tab === 'users' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-2.5 sm:items-center justify-between">
              <div className="relative flex-1 max-w-sm">
                <Search
                  className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  style={{ color: 'var(--text-muted)' }}
                />
                <input
                  type="text"
                  value={userQuery}
                  onChange={(e) => setUserQuery(e.target.value)}
                  placeholder="Search by email or name…"
                  className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm rounded-md border outline-none focus:border-[var(--accent)]"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              <div className="flex items-center gap-1 p-0.5 rounded-md border text-xs w-fit" style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}>
                {[
                  { id: '', label: 'All' },
                  { id: 'free', label: 'Free' },
                  { id: 'plus', label: 'Plus' },
                  { id: 'pro', label: 'Pro' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPlanFilter(opt.id)}
                    className="px-2.5 py-1 rounded font-medium cursor-pointer"
                    style={{
                      backgroundColor: planFilter === opt.id ? 'var(--bg-canvas)' : 'transparent',
                      color: planFilter === opt.id ? 'var(--accent)' : 'var(--text-muted)',
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div
              className="rounded-xl border overflow-hidden"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
            >
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] border-collapse text-left text-xs">
                  <thead>
                    <tr
                      className="border-b uppercase tracking-wider text-[11px]"
                      style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)', color: 'var(--text-muted)' }}
                    >
                      <th className="py-2.5 px-4 font-semibold">User</th>
                      <th className="py-2.5 px-3 font-semibold">Plan</th>
                      <th className="py-2.5 px-3 font-semibold">Usage</th>
                      <th className="py-2.5 px-3 font-semibold">Sessions</th>
                      <th className="py-2.5 px-3 font-semibold">Joined</th>
                      <th className="py-2.5 px-4 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: 'var(--border)' }}>
                    {loadingUsers ? (
                      <tr>
                        <td colSpan={6} className="py-10 text-center" style={{ color: 'var(--text-muted)' }}>
                          <Loader2 className="w-4 h-4 animate-spin inline-block mr-2" />
                          Loading users…
                        </td>
                      </tr>
                    ) : users.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-10 text-center" style={{ color: 'var(--text-muted)' }}>
                          No users match your filter.
                        </td>
                      </tr>
                    ) : (
                      users.map((u) => {
                        const isSelf = u.id === user.id;
                        return (
                          <tr key={u.id} className="hover:bg-[var(--bg-hover)]/40">
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-2">
                                <span className="font-medium text-[13px]">{u.username}</span>
                                {u.isAdmin && (
                                  <span
                                    className="px-1.5 py-0.5 rounded text-[10px] font-semibold"
                                    style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}
                                  >
                                    Admin
                                  </span>
                                )}
                                {isSelf && (
                                  <span
                                    className="px-1.5 py-0.5 rounded text-[10px] font-medium"
                                    style={{ backgroundColor: 'var(--bg-chrome)', color: 'var(--text-muted)' }}
                                  >
                                    You
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                {u.email}
                              </div>
                            </td>

                            <td className="py-3 px-3">
                              <select
                                value={u.plan}
                                disabled={busyAction === `plan:${u.id}`}
                                onChange={(e) => void handleChangePlan(u, e.target.value as PlanTier)}
                                className="px-2 py-1 rounded border text-xs font-medium outline-none cursor-pointer"
                                style={{
                                  backgroundColor: 'var(--bg-canvas)',
                                  borderColor: 'var(--border-strong)',
                                  color: 'var(--text-primary)',
                                }}
                              >
                                <option value="free">Free</option>
                                <option value="plus">Plus</option>
                                <option value="pro">Pro</option>
                              </select>
                            </td>

                            <td className="py-3 px-3 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                              <div>
                                {u.feedsCount} feeds · {u.foldersCount} folders · {u.tagsCount} tags
                              </div>
                              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                {u.rulesCount} rules · {u.starredCount} starred · {u.mobilizationsToday} mob today
                              </div>
                            </td>

                            <td className="py-3 px-3 tabular-nums">
                              {u.activeSessions}
                            </td>

                            <td className="py-3 px-3 tabular-nums" style={{ color: 'var(--text-muted)' }}>
                              {formatDate(u.createdAt)}
                            </td>

                            <td className="py-3 px-4">
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  disabled={isSelf || busyAction === `admin:${u.id}`}
                                  onClick={() => void handleToggleAdmin(u)}
                                  title={isSelf ? 'Cannot change own admin role' : u.isAdmin ? 'Revoke admin' : 'Make admin'}
                                  className="touch-icon-btn p-1.5 rounded border hover:bg-[var(--bg-hover)] disabled:opacity-35 cursor-pointer"
                                  style={{ borderColor: 'var(--border)', color: u.isAdmin ? 'var(--accent)' : 'var(--text-muted)' }}
                                >
                                  <Shield className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  disabled={busyAction === `sessions:${u.id}`}
                                  onClick={() => void handleRevokeSessions(u)}
                                  title="Revoke active sessions"
                                  className="touch-icon-btn p-1.5 rounded border hover:bg-[var(--bg-hover)] disabled:opacity-35 cursor-pointer"
                                  style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
                                >
                                  <KeyRound className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  disabled={isSelf || busyAction === `delete:${u.id}`}
                                  onClick={() => void handleDeleteUser(u)}
                                  title={isSelf ? 'Cannot delete own account' : 'Delete user'}
                                  className="touch-icon-btn p-1.5 rounded border hover:bg-[var(--bg-hover)] hover:text-[var(--danger)] disabled:opacity-35 cursor-pointer"
                                  style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* FEED HEALTH TAB */}
        {tab === 'feeds' && overview && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold">Failing Feeds ({overview.failingFeeds.length})</h2>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  Feeds that returned an error on their last fetch (automatically backed off to 60 minutes in cron).
                </p>
              </div>
            </div>

            {overview.failingFeeds.length === 0 ? (
              <div
                className="rounded-xl border py-12 px-6 text-center text-xs"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)', color: 'var(--text-muted)' }}
              >
                All fetched feeds are healthy — zero errors recorded.
              </div>
            ) : (
              <div
                className="rounded-xl border overflow-hidden divide-y"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
              >
                {overview.failingFeeds.map((feed) => (
                  <div
                    key={feed.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 shrink-0" style={{ color: 'var(--danger)' }} />
                        <span className="text-sm font-medium truncate">{feed.title}</span>
                        <span
                          className="px-1.5 py-0.5 rounded text-[11px] font-medium shrink-0"
                          style={{
                            backgroundColor: 'rgba(220, 38, 38, 0.1)',
                            color: 'var(--danger)',
                          }}
                        >
                          {feed.lastError}
                        </span>
                      </div>
                      <div className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>
                        {feed.url}
                      </div>
                      <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                        {feed.subscriberCount} subscriber{feed.subscriberCount === 1 ? '' : 's'} · {feed.articleCount} articles ·{' '}
                        {feed.lastFetchedAt
                          ? `Last tried ${formatRelativeTime(feed.lastFetchedAt)}`
                          : 'Never fetched'}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={busyAction === `feed:${feed.id}`}
                      onClick={() => void handleRefreshFeed(feed.id)}
                      className="touch-action-btn px-3 py-1.5 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--bg-hover)] cursor-pointer shrink-0 disabled:opacity-50"
                      style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
                    >
                      <RefreshCw
                        className={`w-4 h-4 ${busyAction === `feed:${feed.id}` ? 'animate-spin' : ''}`}
                      />
                      <span>Force refresh</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
};
