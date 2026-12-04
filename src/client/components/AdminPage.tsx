import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ClipboardList,
  Clock,
  Database,
  DollarSign,
  ExternalLink,
  FileText,
  Inbox,
  KeyRound,
  Loader2,
  MessageSquarePlus,
  MousePointerClick,
  Play,
  RefreshCw,
  RotateCcw,
  Rss,
  Search,
  Shield,
  ShieldAlert,
  SlidersHorizontal,
  Trash2,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import {
  MAX_AUDIT_NOTE_LENGTH,
  computeDiscountedAnnualPrice,
  normalizeDiscountPercent,
  type AdminAuditLogEntry,
  type AdminOverview,
  type AdminUserRow,
} from '../../shared/admin';
import type { AdminConfigItem } from '../../shared/config';
import { simulateScaleEconomics, type AdminCostsReport } from '../../shared/costs';
import type { AdminTelemetryOverview } from '../../shared/telemetry';
import type { PlanTier, User } from '../../shared/types';
import { api } from '../api';
import { formatRelativeTime } from '../utils/format';
import { buildAdminUrl, parseAdminTab, type AdminTab } from '../utils/router';
import { AdminSupportPanel } from './AdminSupportPanel';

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

function formatDurationShort(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  if (s < 60) return `${s}s`;
  if (s < 3600) {
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return rem > 0 ? `${m}m ${rem}s` : `${m}m`;
  }
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function formatUsd(amount: number, signed = false): string {
  const abs = Math.abs(amount).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (amount < 0) return `-$${abs}`;
  if (signed && amount > 0) return `+$${abs}`;
  return `$${abs}`;
}

export const AdminPage: React.FC<AdminPageProps> = ({
  user,
  onBackToReader,
  onSelfUserUpdated,
  onToast,
}) => {
  const [tab, setTab] = useState<AdminTab>(() =>
    typeof window !== 'undefined' ? parseAdminTab(window.location.pathname) : 'overview'
  );

  const selectTab = useCallback((nextTab: AdminTab) => {
    setTab(nextTab);
    if (typeof window !== 'undefined') {
      const nextUrl = buildAdminUrl(nextTab);
      if (window.location.pathname !== nextUrl) {
        window.history.pushState(null, '', nextUrl);
      }
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setTab(parseAdminTab(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [telemetryData, setTelemetryData] = useState<AdminTelemetryOverview | null>(null);
  const [loadingTelemetry, setLoadingTelemetry] = useState(false);
  const [costsData, setCostsData] = useState<AdminCostsReport | null>(null);
  const [loadingCosts, setLoadingCosts] = useState(false);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLogEntry[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [auditQuery, setAuditQuery] = useState('');
  const [auditTargetFilter, setAuditTargetFilter] = useState<string>('');
  const [configItems, setConfigItems] = useState<AdminConfigItem[]>([]);
  const [loadingConfig, setLoadingConfig] = useState(false);
  const [configQuery, setConfigQuery] = useState('');
  const [configCategoryFilter, setConfigCategoryFilter] = useState<string>('');
  const [configDrafts, setConfigDrafts] = useState<Record<string, string>>({});
  const [savingConfigKey, setSavingConfigKey] = useState<string | null>(null);
  const [supportOpenCount, setSupportOpenCount] = useState<number | undefined>(undefined);
  const [supportRefreshSignal, setSupportRefreshSignal] = useState(0);
  const [openNoteEntryId, setOpenNoteEntryId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [savingNoteEntryId, setSavingNoteEntryId] = useState<string | null>(null);
  const [simFree, setSimFree] = useState(100);
  const [simPlus, setSimPlus] = useState(10);
  const [simPro, setSimPro] = useState(2);
  const [simMonths, setSimMonths] = useState(12);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [userQuery, setUserQuery] = useState('');
  const [planFilter, setPlanFilter] = useState<string>('');
  const [planDialogUser, setPlanDialogUser] = useState<AdminUserRow | null>(null);
  const [planDialogTier, setPlanDialogTier] = useState<PlanTier>('free');
  const [planDialogDiscount, setPlanDialogDiscount] = useState('0');
  const [planDialogJustification, setPlanDialogJustification] = useState('');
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

  const loadTelemetry = useCallback(async () => {
    if (!user.isAdmin) return;
    setLoadingTelemetry(true);
    try {
      const data = await api.getAdminTelemetry();
      setTelemetryData(data);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load telemetry');
    } finally {
      setLoadingTelemetry(false);
    }
  }, [user.isAdmin, onToast]);

  const loadCosts = useCallback(async () => {
    if (!user.isAdmin) return;
    setLoadingCosts(true);
    try {
      const data = await api.getAdminCosts();
      setCostsData(data);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load resource costs');
    } finally {
      setLoadingCosts(false);
    }
  }, [user.isAdmin, onToast]);

  const simulatedCosts = useMemo(
    () =>
      simulateScaleEconomics({
        freeUsers: simFree,
        plusUsers: simPlus,
        proUsers: simPro,
        archiveMonths: simMonths,
        avgArticleDiskBytes: costsData?.usage.avgArticleDiskBytes ?? 1_200,
        avgArticleR2Bytes: costsData?.usage.avgArticleR2Bytes ?? 2_000,
      }),
    [simFree, simPlus, simPro, simMonths, costsData?.usage.avgArticleDiskBytes, costsData?.usage.avgArticleR2Bytes]
  );

  useEffect(() => {
    if (!user.isAdmin) return;
    void loadOverview();
    void api
      .getAdminSupportTickets({ status: 'open' })
      .then((res) => setSupportOpenCount(res.counts.open))
      .catch(() => {});
  }, [user.isAdmin, loadOverview]);

  useEffect(() => {
    if (!user.isAdmin || tab !== 'telemetry') return;
    void loadTelemetry();
  }, [user.isAdmin, tab, loadTelemetry]);

  useEffect(() => {
    if (!user.isAdmin || tab !== 'costs') return;
    void loadCosts();
  }, [user.isAdmin, tab, loadCosts]);

  const loadAuditLogs = useCallback(
    async (q = auditQuery, targetType = auditTargetFilter) => {
      if (!user.isAdmin) return;
      setLoadingAudit(true);
      try {
        const res = await api.getAdminAuditLogs({
          q: q.trim() || undefined,
          targetType: targetType || undefined,
          limit: 100,
        });
        setAuditLogs(res.entries);
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Failed to load audit trail');
      } finally {
        setLoadingAudit(false);
      }
    },
    [user.isAdmin, auditQuery, auditTargetFilter, onToast]
  );

  useEffect(() => {
    if (!user.isAdmin || tab !== 'users') return;
    const timer = window.setTimeout(() => {
      void loadUsers(userQuery, planFilter);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [user.isAdmin, tab, userQuery, planFilter, loadUsers]);

  useEffect(() => {
    if (!user.isAdmin || tab !== 'audit') return;
    const timer = window.setTimeout(() => {
      void loadAuditLogs(auditQuery, auditTargetFilter);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [user.isAdmin, tab, auditQuery, auditTargetFilter, loadAuditLogs]);

  const loadConfig = useCallback(async () => {
    if (!user.isAdmin) return;
    setLoadingConfig(true);
    try {
      const res = await api.getAdminConfig();
      setConfigItems(res.items);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load config');
    } finally {
      setLoadingConfig(false);
    }
  }, [user.isAdmin, onToast]);

  useEffect(() => {
    if (!user.isAdmin || tab !== 'config') return;
    void loadConfig();
  }, [user.isAdmin, tab, loadConfig]);

  const handleSaveConfigValue = async (
    item: AdminConfigItem,
    nextValue: boolean | number | string
  ) => {
    setSavingConfigKey(item.key);
    try {
      const { item: updated } = await api.updateAdminConfig(item.key, { value: nextValue });
      setConfigItems((prev) => prev.map((c) => (c.key === item.key ? updated : c)));
      setConfigDrafts((prev) => {
        const copy = { ...prev };
        delete copy[item.key];
        return copy;
      });
      onToast(`Updated ${item.key}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update config');
    } finally {
      setSavingConfigKey(null);
    }
  };

  const handleResetConfig = async (item: AdminConfigItem) => {
    setSavingConfigKey(item.key);
    try {
      const { item: updated } = await api.updateAdminConfig(item.key, { reset: true });
      setConfigItems((prev) => prev.map((c) => (c.key === item.key ? updated : c)));
      setConfigDrafts((prev) => {
        const copy = { ...prev };
        delete copy[item.key];
        return copy;
      });
      onToast(`Reset ${item.key} to default`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to reset config');
    } finally {
      setSavingConfigKey(null);
    }
  };

  const handleAddAuditNote = async (entryId: string) => {
    const trimmed = noteDraft.trim();
    if (!trimmed || savingNoteEntryId) return;
    setSavingNoteEntryId(entryId);
    try {
      const { note } = await api.addAdminAuditNote(entryId, trimmed);
      setAuditLogs((prev) =>
        prev.map((item) => (item.id === entryId ? { ...item, notes: [...(item.notes ?? []), note] } : item))
      );
      setNoteDraft('');
      setOpenNoteEntryId(null);
      onToast('Note added');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to add note');
    } finally {
      setSavingNoteEntryId(null);
    }
  };

  const openPlanDialog = (target: AdminUserRow) => {
    setPlanDialogUser(target);
    setPlanDialogTier(target.plan);
    setPlanDialogDiscount(String(target.discountPercent));
    setPlanDialogJustification('');
  };

  const closePlanDialog = () => {
    if (busyAction?.startsWith('plan-dialog:')) return;
    setPlanDialogUser(null);
    setPlanDialogJustification('');
  };

  useEffect(() => {
    if (!planDialogUser) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busyAction?.startsWith('plan-dialog:')) {
        setPlanDialogUser(null);
        setPlanDialogJustification('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [planDialogUser, busyAction]);

  const handleSubmitPlanDialog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!planDialogUser) return;

    const trimmedDiscount = planDialogDiscount.trim();
    const parsedDiscount = trimmedDiscount === '' ? 0 : Number(trimmedDiscount);
    if (!Number.isFinite(parsedDiscount) || parsedDiscount < 0 || parsedDiscount > 100) {
      onToast('Discount must be a percentage between 0 and 100');
      return;
    }
    const nextDiscount = normalizeDiscountPercent(parsedDiscount);
    const trimmedJustification = planDialogJustification.trim();
    if (!trimmedJustification) {
      onToast('Justification is required');
      return;
    }

    const planChanged = planDialogTier !== planDialogUser.plan;
    const discountChanged = nextDiscount !== planDialogUser.discountPercent;
    if (!planChanged && !discountChanged) {
      onToast('No plan or discount changes to apply');
      return;
    }

    const target = planDialogUser;
    setBusyAction(`plan-dialog:${target.id}`);
    try {
      await api.updateAdminUser(target.id, {
        ...(planChanged ? { plan: planDialogTier } : {}),
        ...(discountChanged ? { discountPercent: nextDiscount } : {}),
        justification: trimmedJustification,
      });
      setUsers((prev) =>
        prev.map((u) =>
          u.id === target.id
            ? { ...u, plan: planDialogTier, discountPercent: nextDiscount }
            : u
        )
      );
      setPlanDialogUser(null);
      setPlanDialogJustification('');
      setCostsData(null);

      const parts: string[] = [];
      if (planChanged) parts.push(`plan → ${planDialogTier.toUpperCase()}`);
      if (discountChanged) parts.push(`discount → ${nextDiscount}%`);
      onToast(`Updated ${target.email} (${parts.join(', ')})`);

      if (target.id === user.id && planChanged) {
        await onSelfUserUpdated();
      }
      if (planChanged) {
        void loadOverview();
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update plan & discount');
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
        <div className="max-w-[1920px] mx-auto px-4 sm:px-6 lg:px-8 xl:px-10 h-14 flex items-center justify-between gap-3">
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
                if (tab === 'telemetry') void loadTelemetry();
                if (tab === 'costs') void loadCosts();
                if (tab === 'config') void loadConfig();
                if (tab === 'support') setSupportRefreshSignal((n) => n + 1);
                if (tab === 'audit') void loadAuditLogs();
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
        <div className="max-w-[1920px] mx-auto px-4 sm:px-6 lg:px-8 xl:px-10 flex items-center gap-5 border-t text-xs font-medium overflow-x-auto" style={{ borderColor: 'var(--border)' }}>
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
              {
                id: 'telemetry',
                label: 'Telemetry',
                Icon: Activity,
                count: telemetryData?.totals.events24h,
              },
              {
                id: 'costs',
                label: 'Costs & Margins',
                Icon: DollarSign,
              },
              {
                id: 'config',
                label: 'Config',
                Icon: SlidersHorizontal,
              },
              {
                id: 'support',
                label: 'Support',
                Icon: Inbox,
                count: supportOpenCount,
              },
              {
                id: 'audit',
                label: 'Audit Trail',
                Icon: ClipboardList,
              },
            ] as const
          ).map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTab(item.id)}
                className="py-2.5 border-b-2 inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0"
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

      <main className="max-w-[1920px] mx-auto px-4 sm:px-6 lg:px-8 xl:px-10 py-6 sm:py-8 space-y-6">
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

        <div key={tab} className="view-transition-enter space-y-6">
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
                        Full-text cached: {overview.articles.extracted.toLocaleString()} · Today: {overview.articles.extractionsToday}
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
              <div className="relative flex-1 max-w-md">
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
                      <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Last Login</th>
                      <th className="py-2.5 px-3 font-semibold">Joined</th>
                      <th className="py-2.5 px-3 font-semibold">Discount</th>
                      <th className="py-2.5 px-4 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: 'var(--border)' }}>
                    {loadingUsers ? (
                      <tr>
                        <td colSpan={8} className="py-10 text-center" style={{ color: 'var(--text-muted)' }}>
                          <Loader2 className="w-4 h-4 animate-spin inline-block mr-2" />
                          Loading users…
                        </td>
                      </tr>
                    ) : users.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-10 text-center" style={{ color: 'var(--text-muted)' }}>
                          No users match your filter.
                        </td>
                      </tr>
                    ) : (
                      users.map((u) => {
                        const isSelf = u.id === user.id;
                        const effectiveAnnual = computeDiscountedAnnualPrice(u.plan, u.discountPercent);
                        const planLabel = u.plan === 'pro' ? 'Pro' : u.plan === 'plus' ? 'Plus' : 'Free';
                        const planDisplay =
                          u.discountPercent > 0 ? `${planLabel} (${u.discountPercent}% off)` : planLabel;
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
                              <button
                                type="button"
                                onClick={() => openPlanDialog(u)}
                                title={`Change plan or discount for ${u.email}`}
                                className="touch-action-btn inline-flex items-center whitespace-nowrap text-xs font-medium underline underline-offset-2 decoration-dotted hover:decoration-solid cursor-pointer bg-transparent border-0 p-0"
                                style={{ color: 'var(--accent)' }}
                              >
                                {planDisplay}
                              </button>
                            </td>

                            <td className="py-3 px-3 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                              <div>
                                {u.feedsCount} feeds · {u.foldersCount} folders · {u.tagsCount} tags
                              </div>
                              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                {u.rulesCount} rules · {u.starredCount} starred · {u.extractionsToday} full-text today
                              </div>
                            </td>

                            <td className="py-3 px-3 tabular-nums">
                              {u.activeSessions}
                            </td>

                            <td
                              className="py-3 px-3 tabular-nums whitespace-nowrap"
                              title={
                                u.lastLoginAt
                                  ? `Last signed in: ${new Date(u.lastLoginAt).toLocaleString()}${
                                      u.lastActiveAt
                                        ? `\nLast active: ${new Date(u.lastActiveAt).toLocaleString()}`
                                        : ''
                                    }`
                                  : 'Never signed in'
                              }
                            >
                              {u.lastLoginAt ? (
                                <>
                                  <div style={{ color: 'var(--text-primary)' }}>
                                    {formatRelativeTime(u.lastLoginAt)}
                                  </div>
                                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                    {u.lastActiveAt && u.lastActiveAt - u.lastLoginAt > 60_000
                                      ? `Active ${formatRelativeTime(u.lastActiveAt)}`
                                      : formatDate(u.lastLoginAt)}
                                  </div>
                                </>
                              ) : (
                                <span style={{ color: 'var(--text-muted)' }}>Never</span>
                              )}
                            </td>

                            <td className="py-3 px-3 tabular-nums" style={{ color: 'var(--text-muted)' }}>
                              {formatDate(u.createdAt)}
                            </td>

                            <td className="py-3 px-3">
                              <button
                                type="button"
                                onClick={() => openPlanDialog(u)}
                                title={`Edit plan or discount for ${u.email}`}
                                className="touch-action-btn inline-flex items-center text-xs font-medium tabular-nums underline underline-offset-2 decoration-dotted hover:decoration-solid cursor-pointer bg-transparent border-0 p-0"
                                style={{
                                  color: u.discountPercent > 0 ? 'var(--accent)' : 'var(--text-muted)',
                                }}
                              >
                                {u.discountPercent > 0 ? `${u.discountPercent}%` : '0%'}
                              </button>
                              {u.discountPercent > 0 && (
                                <div
                                  className="text-[11px] font-medium tabular-nums mt-0.5"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  {u.plan === 'free'
                                    ? `${u.discountPercent}% off on upgrade`
                                    : u.discountPercent === 100
                                    ? 'Comp ($0/yr)'
                                    : `${formatUsd(effectiveAnnual)}/yr`}
                                </div>
                              )}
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
          <div className="space-y-6">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div
                className="rounded-xl border p-3.5"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
              >
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Subscribed Feeds</div>
                <div className="text-lg font-semibold tabular-nums mt-0.5">{overview.feeds.subscribed}</div>
              </div>
              <div
                className="rounded-xl border p-3.5"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
              >
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Due for Cron</div>
                <div className="text-lg font-semibold tabular-nums mt-0.5">{overview.feeds.dueNow}</div>
              </div>
              <div
                className="rounded-xl border p-3.5"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
              >
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Backed Off (Quiet)</div>
                <div className="text-lg font-semibold tabular-nums mt-0.5">{overview.feeds.backedOff}</div>
              </div>
              <div
                className="rounded-xl border p-3.5"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
              >
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Failing</div>
                <div
                  className="text-lg font-semibold tabular-nums mt-0.5"
                  style={{ color: overview.feeds.failing > 0 ? 'var(--danger)' : undefined }}
                >
                  {overview.feeds.failing}
                </div>
              </div>
            </div>

            <div
              className={
                overview.backedOffFeeds && overview.backedOffFeeds.length > 0
                  ? 'grid grid-cols-1 xl:grid-cols-2 gap-6 items-start'
                  : 'space-y-6'
              }
            >
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold">Failing Feeds ({overview.failingFeeds.length})</h2>
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    Feeds that returned an error on their last fetch (exponentially backed off 1h → 24h in cron).
                  </p>
                </div>
              </div>

              {overview.failingFeeds.length === 0 ? (
                <div
                  className="rounded-xl border py-10 px-6 text-center text-xs"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)', color: 'var(--text-muted)' }}
                >
                  All fetched feeds are healthy — zero errors recorded.
                </div>
              ) : (
                <div
                  className="rounded-xl border overflow-hidden divide-y"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
                >
                  {overview.failingFeeds.map((feed) => {
                    const nextMins =
                      feed.nextFetchAt != null
                        ? Math.max(0, Math.round((feed.nextFetchAt - Date.now()) / 60_000))
                        : null;
                    return (
                      <div
                        key={feed.id}
                        className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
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
                            {feed.consecutiveErrors ? ` · ${feed.consecutiveErrors} error streak` : ''}
                            {nextMins !== null
                              ? ` · Next check ${nextMins === 0 ? 'due now' : nextMins >= 60 ? `in ${Math.round(nextMins / 60)}h` : `in ${nextMins}m`}`
                              : ''}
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
                    );
                  })}
                </div>
              )}
            </div>

            {overview.backedOffFeeds && overview.backedOffFeeds.length > 0 && (
              <div className="space-y-3">
                <div>
                  <h2 className="text-sm font-semibold">Adaptive Polling Schedule ({overview.backedOffFeeds.length})</h2>
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    Quiet feeds automatically back off (up to 2h active / 12h weekly / 24h quiet) and snap back when new articles publish.
                  </p>
                </div>
                <div
                  className="rounded-xl border overflow-hidden divide-y"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
                >
                  {overview.backedOffFeeds.map((feed) => {
                    const nextMins =
                      feed.nextFetchAt != null
                        ? Math.max(0, Math.round((feed.nextFetchAt - Date.now()) / 60_000))
                        : null;
                    return (
                      <div
                        key={feed.id}
                        className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="text-sm font-medium truncate">{feed.title}</div>
                          <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                            {feed.consecutiveUnchanged ?? 0} unchanged ·{' '}
                            {feed.lastArticleAt
                              ? `Last post ${formatRelativeTime(feed.lastArticleAt)}`
                              : 'No posts yet'}{' '}
                            ·{' '}
                            {nextMins === null
                              ? 'Unscheduled'
                              : nextMins === 0
                              ? 'Due now'
                              : nextMins >= 60
                              ? `Next check in ${(nextMins / 60).toFixed(1).replace(/\.0$/, '')}h`
                              : `Next check in ${nextMins}m`}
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
                    );
                  })}
                </div>
              </div>
            )}
            </div>
          </div>
        )}

        {/* TELEMETRY TAB (dedicated ANALYTICS_DB) */}
        {tab === 'telemetry' && (
          <div className="space-y-6">
            {loadingTelemetry && !telemetryData ? (
              <div className="py-16 flex items-center justify-center gap-2 text-sm" style={{ color: 'var(--text-muted)' }}>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Loading telemetry from wellspring-analytics…</span>
              </div>
            ) : telemetryData ? (
              <>
                {/* Top KPI cards */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <div
                    className="rounded-xl border p-4"
                    style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
                  >
                    <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
                      <span>Events (7d)</span>
                      <Activity className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                    </div>
                    <div className="mt-2 text-2xl font-semibold tabular-nums">
                      {telemetryData.totals.events7d.toLocaleString()}
                    </div>
                    <div className="mt-1 text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      {telemetryData.totals.events24h.toLocaleString()} in last 24h ·{' '}
                      {telemetryData.totals.eventsTotal.toLocaleString()} all-time
                    </div>
                  </div>

                  <div
                    className="rounded-xl border p-4"
                    style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
                  >
                    <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
                      <span>Reading time (7d)</span>
                      <Clock className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                    </div>
                    <div className="mt-2 text-2xl font-semibold tabular-nums">
                      {formatDurationShort(telemetryData.totals.totalReadSec7d)}
                    </div>
                    <div className="mt-1 text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      Avg {formatDurationShort(telemetryData.totals.avgReadSecPerArticle7d)} per opened article
                    </div>
                  </div>

                  <div
                    className="rounded-xl border p-4"
                    style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
                  >
                    <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
                      <span>Opens &amp; Clicks (7d)</span>
                      <MousePointerClick className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                    </div>
                    <div className="mt-2 text-2xl font-semibold tabular-nums">
                      {telemetryData.totals.opens7d.toLocaleString()}
                    </div>
                    <div className="mt-1 text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      {telemetryData.totals.outboundClicks7d.toLocaleString()} outbound site clicks
                    </div>
                  </div>

                  <div
                    className="rounded-xl border p-4"
                    style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
                  >
                    <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
                      <span>Active readers (7d)</span>
                      <Users className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                    </div>
                    <div className="mt-2 text-2xl font-semibold tabular-nums">
                      {telemetryData.totals.activeReaders7d.toLocaleString()}
                    </div>
                    <div className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Stored in wellspring-analytics D1
                    </div>
                  </div>
                </div>

                {/* Top Articles & Top Feeds side-by-side on wide monitors */}
                <div className="grid grid-cols-1 2xl:grid-cols-2 gap-6 items-start">
                {/* Top Articles (7d) */}
                <div
                  className="rounded-xl border overflow-hidden"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
                >
                  <div
                    className="px-4 py-3 border-b flex items-center justify-between"
                    style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
                  >
                    <h2 className="text-sm font-semibold">Most Popular Articles (7 days)</h2>
                    <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Ranked by readers, dwell time, clicks &amp; stars
                    </span>
                  </div>
                  {telemetryData.topArticles7d.length === 0 ? (
                    <div className="p-8 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                      No article telemetry recorded in the last 7 days yet. Open and read articles to see live metrics.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left border-collapse">
                        <thead>
                          <tr className="border-b" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
                            <th className="py-2.5 px-4 font-medium">Article</th>
                            <th className="py-2.5 px-3 font-medium text-right">Readers</th>
                            <th className="py-2.5 px-3 font-medium text-right">Opens</th>
                            <th className="py-2.5 px-3 font-medium text-right">Clicks</th>
                            <th className="py-2.5 px-3 font-medium text-right">Avg Read</th>
                            <th className="py-2.5 px-3 font-medium text-right">Total Time</th>
                            <th className="py-2.5 px-4 font-medium text-right">Score</th>
                          </tr>
                        </thead>
                        <tbody>
                          {telemetryData.topArticles7d.map((art) => (
                            <tr
                              key={art.articleId}
                              className="border-t hover:bg-[var(--bg-hover)]/40"
                              style={{ borderColor: 'var(--border)' }}
                            >
                              <td className="py-2.5 px-4 max-w-xs xl:max-w-md 2xl:max-w-[280px]">
                                <a
                                  href={art.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="font-medium hover:underline inline-flex items-center gap-1 max-w-full"
                                >
                                  <span className="truncate">{art.title}</span>
                                  <ExternalLink className="w-3 h-3 shrink-0 opacity-60" />
                                </a>
                                <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                                  {art.feedTitle}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-right tabular-nums">{art.uniqueReaders}</td>
                              <td className="py-2.5 px-3 text-right tabular-nums">{art.opens}</td>
                              <td className="py-2.5 px-3 text-right tabular-nums">{art.outboundClicks}</td>
                              <td className="py-2.5 px-3 text-right tabular-nums">
                                {formatDurationShort(art.avgReadSec)}
                              </td>
                              <td className="py-2.5 px-3 text-right tabular-nums">
                                {formatDurationShort(art.totalReadSec)}
                              </td>
                              <td
                                className="py-2.5 px-4 text-right font-semibold tabular-nums"
                                style={{ color: 'var(--accent)' }}
                              >
                                {art.score.toFixed(1)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Top Feeds (30d) */}
                <div
                  className="rounded-xl border overflow-hidden"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
                >
                  <div
                    className="px-4 py-3 border-b flex items-center justify-between"
                    style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
                  >
                    <h2 className="text-sm font-semibold">Most Engaging Feeds (30 days)</h2>
                    <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Powers personalized site suggestions
                    </span>
                  </div>
                  {telemetryData.topFeeds30d.length === 0 ? (
                    <div className="p-8 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                      No feed engagement recorded in the last 30 days yet.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left border-collapse">
                        <thead>
                          <tr className="border-b" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
                            <th className="py-2.5 px-4 font-medium">Feed</th>
                            <th className="py-2.5 px-3 font-medium text-right">Subscribers</th>
                            <th className="py-2.5 px-3 font-medium text-right">Readers</th>
                            <th className="py-2.5 px-3 font-medium text-right">Opens</th>
                            <th className="py-2.5 px-3 font-medium text-right">Clicks</th>
                            <th className="py-2.5 px-3 font-medium text-right">Avg Read</th>
                            <th className="py-2.5 px-4 font-medium text-right">Total Time</th>
                          </tr>
                        </thead>
                        <tbody>
                          {telemetryData.topFeeds30d.map((f) => (
                            <tr
                              key={f.feedId}
                              className="border-t hover:bg-[var(--bg-hover)]/40"
                              style={{ borderColor: 'var(--border)' }}
                            >
                              <td className="py-2.5 px-4 max-w-xs xl:max-w-md 2xl:max-w-[280px]">
                                <div className="font-medium truncate">{f.title}</div>
                                <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                                  {f.feedUrl}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-right tabular-nums">{f.subscriberCount}</td>
                              <td className="py-2.5 px-3 text-right tabular-nums">{f.uniqueReaders}</td>
                              <td className="py-2.5 px-3 text-right tabular-nums">{f.opens}</td>
                              <td className="py-2.5 px-3 text-right tabular-nums">{f.outboundClicks}</td>
                              <td className="py-2.5 px-3 text-right tabular-nums">
                                {formatDurationShort(f.avgReadSec)}
                              </td>
                              <td className="py-2.5 px-4 text-right tabular-nums">
                                {formatDurationShort(f.totalReadSec)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
                </div>
              </>
            ) : null}
          </div>
        )}

        {/* COSTS & MARGINS TAB */}
        {tab === 'costs' && (
          <div className="space-y-6">
            {loadingCosts && !costsData ? (
              <div className="py-16 flex items-center justify-center gap-2 text-sm" style={{ color: 'var(--text-muted)' }}>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Measuring Cloudflare Workers, D1, R2, KV &amp; billing costs…</span>
              </div>
            ) : costsData ? (
              <>
                {/* Top Cost & Margin KPI Cards */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <div
                    className="rounded-xl border p-4"
                    style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
                  >
                    <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
                      <span>Est. Monthly Cost</span>
                      <DollarSign className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                    </div>
                    <div className="mt-2 text-2xl font-semibold tabular-nums">
                      {formatUsd(costsData.costs.totalMonthlyUsd)}
                    </div>
                    <div className="mt-1 text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      {formatUsd(costsData.costs.totalAnnualUsd)}/yr ·{' '}
                      {costsData.costs.cloudflareOverageMonthlyUsd > 0
                        ? `${formatUsd(costsData.costs.cloudflareOverageMonthlyUsd)} CF overage`
                        : '$0.00 CF overage'}
                    </div>
                  </div>

                  <div
                    className="rounded-xl border p-4"
                    style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
                  >
                    <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
                      <span>Monthly Revenue</span>
                      <TrendingUp className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                    </div>
                    <div className="mt-2 text-2xl font-semibold tabular-nums">
                      {formatUsd(costsData.revenue.mrrUsd)}
                    </div>
                    <div className="mt-1 text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      {formatUsd(costsData.revenue.arrUsd)}/yr · {costsData.usage.plusUsers} Plus ·{' '}
                      {costsData.usage.proUsers} Pro
                    </div>
                    {costsData.revenue.discountAnnualUsd > 0 && (
                      <div className="mt-0.5 text-[11px] tabular-nums" style={{ color: 'var(--accent)' }}>
                        -{formatUsd(costsData.revenue.discountMonthlyUsd)}/mo discounts ({costsData.revenue.discountedPaidUsers}{' '}
                        user{costsData.revenue.discountedPaidUsers === 1 ? '' : 's'}
                        {costsData.revenue.compedPaidUsers > 0
                          ? `, ${costsData.revenue.compedPaidUsers} comped`
                          : ''}
                        )
                      </div>
                    )}
                  </div>

                  <div
                    className="rounded-xl border p-4"
                    style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
                  >
                    <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
                      <span>Net Profit / Margin</span>
                      <Activity
                        className="w-4 h-4"
                        style={{
                          color:
                            costsData.margins.netProfitMonthlyUsd >= 0
                              ? 'var(--accent)'
                              : 'var(--danger)',
                        }}
                      />
                    </div>
                    <div
                      className="mt-2 text-2xl font-semibold tabular-nums"
                      style={{
                        color:
                          costsData.margins.netProfitMonthlyUsd >= 0
                            ? 'var(--text-primary)'
                            : 'var(--danger)',
                      }}
                    >
                      {formatUsd(costsData.margins.netProfitMonthlyUsd, true)}
                      <span className="text-xs font-normal ml-1" style={{ color: 'var(--text-muted)' }}>
                        /mo
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      {costsData.margins.grossMarginPct !== null
                        ? `${costsData.margins.grossMarginPct.toFixed(1)}% margin`
                        : 'No paid revenue yet'}{' '}
                      · Break-even: {costsData.costs.plusUsersToBreakEven} Plus
                    </div>
                  </div>

                  <div
                    className="rounded-xl border p-4"
                    style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
                  >
                    <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
                      <span>Cost per User</span>
                      <Users className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                    </div>
                    <div className="mt-2 text-2xl font-semibold tabular-nums">
                      {formatUsd(costsData.costs.costPerUserMonthlyUsd)}
                      <span className="text-xs font-normal ml-1" style={{ color: 'var(--text-muted)' }}>
                        /mo
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      {costsData.usage.totalUsers} users · ~
                      {(costsData.usage.avgArticleDiskBytes / 1024).toFixed(1)} KB D1 +{' '}
                      {((costsData.usage.avgArticleR2Bytes ?? 0) / 1024).toFixed(1)} KB R2/article
                    </div>
                  </div>
                </div>

                {/* Itemized Cost Breakdown + Quotas side-by-side on wide monitors */}
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                {/* Itemized Resource Cost Breakdown */}
                <div
                  className="xl:col-span-7 rounded-xl border overflow-hidden"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
                >
                  <div
                    className="px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2"
                    style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
                  >
                    <h2 className="text-sm font-semibold">Itemized Resource Cost Breakdown</h2>
                    <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Live estimates from wellspring-core, wellspring-analytics, wellspring-ops, R2 &amp; KV at Cloudflare Workers Paid rates
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead>
                        <tr className="border-b" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
                          <th className="py-2.5 px-4 font-medium">Resource</th>
                          <th className="py-2.5 px-3 font-medium">Current Usage</th>
                          <th className="py-2.5 px-3 font-medium">Included / Rate</th>
                          <th className="py-2.5 px-3 font-medium text-right">Monthly</th>
                          <th className="py-2.5 px-4 font-medium text-right">Annual</th>
                        </tr>
                      </thead>
                      <tbody>
                        {costsData.lineItems.map((item) => (
                          <tr
                            key={item.id}
                            className="border-t hover:bg-[var(--bg-hover)]/40"
                            style={{ borderColor: 'var(--border)' }}
                          >
                            <td className="py-2.5 px-4 font-medium">
                              <div className="flex items-center gap-2">
                                <span>{item.label}</span>
                                {item.category === 'cloudflare' && !item.isOverage && (
                                  <span
                                    className="px-1.5 py-0.5 rounded text-[10px] font-medium"
                                    style={{
                                      backgroundColor: 'var(--accent-subtle)',
                                      color: 'var(--accent)',
                                    }}
                                  >
                                    Included
                                  </span>
                                )}
                                {item.isOverage && (
                                  <span
                                    className="px-1.5 py-0.5 rounded text-[10px] font-medium"
                                    style={{
                                      backgroundColor: 'rgba(217, 119, 6, 0.14)',
                                      color: 'var(--star)',
                                    }}
                                  >
                                    Overage
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                              {item.usageLabel}
                            </td>
                            <td className="py-2.5 px-3" style={{ color: 'var(--text-muted)' }}>
                              {item.allowanceLabel}
                            </td>
                            <td className="py-2.5 px-3 text-right font-medium tabular-nums">
                              {formatUsd(item.monthlyUsd)}
                            </td>
                            <td
                              className="py-2.5 px-4 text-right tabular-nums"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              {formatUsd(item.annualUsd)}
                            </td>
                          </tr>
                        ))}
                        <tr
                          className="border-t-2 font-semibold"
                          style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-chrome)' }}
                        >
                          <td className="py-3 px-4" colSpan={3}>
                            Total Estimated Operating Cost
                          </td>
                          <td className="py-3 px-3 text-right tabular-nums">
                            {formatUsd(costsData.costs.totalMonthlyUsd)}
                          </td>
                          <td className="py-3 px-4 text-right tabular-nums">
                            {formatUsd(costsData.costs.totalAnnualUsd)}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Cloudflare Quota & Database Cap Meters */}
                <div
                  className="xl:col-span-5 rounded-xl border p-4 sm:p-5 space-y-4"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold">Cloudflare Quotas &amp; D1 Database Caps</h2>
                    <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Each D1 database has a 10 GB max limit
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2 gap-3.5">
                    {costsData.quotas.map((q) => {
                      const barColor =
                        q.severity === 'danger'
                          ? 'var(--danger)'
                          : q.severity === 'warn'
                            ? 'var(--star)'
                            : 'var(--accent)';
                      return (
                        <div
                          key={q.id}
                          className="rounded-lg border p-3 space-y-1.5"
                          style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-medium truncate">{q.label}</span>
                            <span className="font-semibold tabular-nums shrink-0" style={{ color: barColor }}>
                              {q.pct.toFixed(1)}%
                            </span>
                          </div>
                          <div
                            className="h-2 rounded-full overflow-hidden"
                            style={{ backgroundColor: 'var(--bg-canvas)' }}
                          >
                            <div
                              className="h-full rounded-full transition-all"
                              style={{
                                width: `${Math.max(q.pct > 0 ? 1.5 : 0, Math.min(100, q.pct))}%`,
                                backgroundColor: barColor,
                              }}
                            />
                          </div>
                          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            {q.note}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
                </div>

                {/* Interactive What-If Scale & Margin Simulator */}
                <div
                  className="rounded-xl border overflow-hidden"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
                >
                  <div
                    className="px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2"
                    style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
                  >
                    <div className="flex items-center gap-2">
                      <SlidersHorizontal className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                      <h2 className="text-sm font-semibold">Scale &amp; Margin Simulator</h2>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      {[
                        { label: '10 users (2 Plus)', f: 8, p: 2, pr: 0, m: 12 },
                        { label: '100 Free + 10 Plus', f: 100, p: 10, pr: 0, m: 12 },
                        { label: '500 users (10% paid)', f: 450, p: 35, pr: 15, m: 12 },
                        { label: '2,000 users (Yr 2)', f: 1800, p: 150, pr: 50, m: 24 },
                      ].map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => {
                            setSimFree(preset.f);
                            setSimPlus(preset.p);
                            setSimPro(preset.pr);
                            setSimMonths(preset.m);
                          }}
                          className="px-2 py-1 rounded border hover:bg-[var(--bg-hover)] cursor-pointer"
                          style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-canvas)' }}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="p-4 sm:p-5 grid grid-cols-1 xl:grid-cols-12 gap-5 items-center">
                    <div className="xl:col-span-5 grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-2 2xl:grid-cols-4 gap-3">
                      <label className="block space-y-1 text-xs">
                        <span style={{ color: 'var(--text-muted)' }}>Free users ($0)</span>
                        <input
                          type="number"
                          min={0}
                          max={100000}
                          value={simFree}
                          onChange={(e) => setSimFree(Math.max(0, Number(e.target.value) || 0))}
                          className="w-full px-2.5 py-1.5 rounded-md border text-sm tabular-nums outline-none"
                          style={{
                            backgroundColor: 'var(--bg-canvas)',
                            borderColor: 'var(--border-strong)',
                            color: 'var(--text-primary)',
                          }}
                        />
                      </label>
                      <label className="block space-y-1 text-xs">
                        <span style={{ color: 'var(--text-muted)' }}>Plus users ($48/yr)</span>
                        <input
                          type="number"
                          min={0}
                          max={100000}
                          value={simPlus}
                          onChange={(e) => setSimPlus(Math.max(0, Number(e.target.value) || 0))}
                          className="w-full px-2.5 py-1.5 rounded-md border text-sm tabular-nums outline-none"
                          style={{
                            backgroundColor: 'var(--bg-canvas)',
                            borderColor: 'var(--border-strong)',
                            color: 'var(--text-primary)',
                          }}
                        />
                      </label>
                      <label className="block space-y-1 text-xs">
                        <span style={{ color: 'var(--text-muted)' }}>Pro users ($89/yr)</span>
                        <input
                          type="number"
                          min={0}
                          max={100000}
                          value={simPro}
                          onChange={(e) => setSimPro(Math.max(0, Number(e.target.value) || 0))}
                          className="w-full px-2.5 py-1.5 rounded-md border text-sm tabular-nums outline-none"
                          style={{
                            backgroundColor: 'var(--bg-canvas)',
                            borderColor: 'var(--border-strong)',
                            color: 'var(--text-primary)',
                          }}
                        />
                      </label>
                      <label className="block space-y-1 text-xs">
                        <span style={{ color: 'var(--text-muted)' }}>Archive age (months)</span>
                        <input
                          type="number"
                          min={1}
                          max={60}
                          value={simMonths}
                          onChange={(e) =>
                            setSimMonths(Math.max(1, Math.min(60, Number(e.target.value) || 1)))
                          }
                          className="w-full px-2.5 py-1.5 rounded-md border text-sm tabular-nums outline-none"
                          style={{
                            backgroundColor: 'var(--bg-canvas)',
                            borderColor: 'var(--border-strong)',
                            color: 'var(--text-primary)',
                          }}
                        />
                      </label>
                    </div>

                    <div
                      className="xl:col-span-7 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 p-3.5 rounded-lg border text-xs"
                      style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
                    >
                      <div>
                        <div style={{ color: 'var(--text-muted)' }}>Projected Revenue</div>
                        <div className="mt-1 text-base font-semibold tabular-nums">
                          {formatUsd(simulatedCosts.revenue.arrUsd)}/yr
                        </div>
                        <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                          {formatUsd(simulatedCosts.revenue.mrrUsd)}/mo
                        </div>
                      </div>
                      <div>
                        <div style={{ color: 'var(--text-muted)' }}>Projected Cost</div>
                        <div className="mt-1 text-base font-semibold tabular-nums">
                          {formatUsd(simulatedCosts.costs.totalAnnualUsd)}/yr
                        </div>
                        <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                          {formatUsd(simulatedCosts.costs.totalMonthlyUsd)}/mo (CF overage{' '}
                          {formatUsd(simulatedCosts.costs.cloudflareOverageMonthlyUsd)})
                        </div>
                      </div>
                      <div>
                        <div style={{ color: 'var(--text-muted)' }}>Projected Profit</div>
                        <div
                          className="mt-1 text-base font-semibold tabular-nums"
                          style={{
                            color:
                              simulatedCosts.margins.netProfitAnnualUsd >= 0
                                ? 'var(--accent)'
                                : 'var(--danger)',
                          }}
                        >
                          {formatUsd(simulatedCosts.margins.netProfitAnnualUsd, true)}/yr
                        </div>
                        <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                          {formatUsd(simulatedCosts.margins.netProfitMonthlyUsd, true)}/mo
                        </div>
                      </div>
                      <div>
                        <div style={{ color: 'var(--text-muted)' }}>Net Margin</div>
                        <div className="mt-1 text-base font-semibold tabular-nums">
                          {simulatedCosts.margins.grossMarginPct !== null
                            ? `${simulatedCosts.margins.grossMarginPct.toFixed(1)}%`
                            : '—'}
                        </div>
                        <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                          ~{simulatedCosts.usage.totalFeeds.toLocaleString()} unique feeds
                        </div>
                      </div>
                      <div>
                        <div style={{ color: 'var(--text-muted)' }}>Est. Core DB + R2</div>
                        <div
                          className="mt-1 text-base font-semibold tabular-nums"
                          style={{
                            color:
                              simulatedCosts.usage.mainDbEstimatedBytes > 8 * 1024 ** 3
                                ? 'var(--danger)'
                                : 'var(--text-primary)',
                          }}
                        >
                          {(simulatedCosts.usage.mainDbEstimatedBytes / 1024 ** 3).toFixed(2)} GB
                          <span className="text-xs font-normal ml-1" style={{ color: 'var(--text-muted)' }}>
                            D1
                          </span>
                        </div>
                        <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                          R2: {((simulatedCosts.usage.r2ContentEstimatedBytes ?? 0) / 1024 ** 3).toFixed(2)} GB ·{' '}
                          {simulatedCosts.usage.mainDbEstimatedBytes > 10 * 1024 ** 3
                            ? 'Exceeds 10 GB cap — split articles_fts'
                            : 'Within 10 GB Core D1 cap'}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </>
            ) : null}
          </div>
        )}

        {/* CONFIG TAB */}
        {tab === 'config' && (() => {
          const categories = Array.from(new Set(configItems.map((i) => i.category)));
          const q = configQuery.trim().toLowerCase();
          const filtered = configItems.filter((item) => {
            if (configCategoryFilter && item.category !== configCategoryFilter) return false;
            if (!q) return true;
            return (
              item.key.toLowerCase().includes(q) ||
              item.label.toLowerCase().includes(q) ||
              item.description.toLowerCase().includes(q) ||
              item.category.toLowerCase().includes(q)
            );
          });

          return (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold">Runtime Configuration</h2>
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    Code-defined settings and feature flags (boolean, integer, float, string). Overrides persist in D1 and log to the Audit Trail.
                  </p>
                </div>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <div
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs sm:w-72"
                    style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-strong)' }}
                  >
                    <Search className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                    <input
                      type="text"
                      value={configQuery}
                      onChange={(e) => setConfigQuery(e.target.value)}
                      placeholder="Filter by key, name, description…"
                      className="flex-1 bg-transparent outline-none min-w-0"
                      style={{ color: 'var(--text-primary)' }}
                    />
                  </div>
                  <select
                    value={configCategoryFilter}
                    onChange={(e) => setConfigCategoryFilter(e.target.value)}
                    className="px-2.5 py-1.5 rounded-md border text-xs font-medium outline-none cursor-pointer"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <option value="">All categories</option>
                    {categories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {loadingConfig && configItems.length === 0 ? (
                <div
                  className="rounded-xl border py-12 text-center text-xs"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)', color: 'var(--text-muted)' }}
                >
                  <Loader2 className="w-4 h-4 animate-spin inline-block mr-2" />
                  Loading config…
                </div>
              ) : filtered.length === 0 ? (
                <div
                  className="rounded-xl border py-12 px-6 text-center text-xs"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)', color: 'var(--text-muted)' }}
                >
                  No config settings match your filter.
                </div>
              ) : (
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-stretch">
                  {filtered.map((item) => {
                      const isSaving = savingConfigKey === item.key;
                      const rawDraft =
                        configDrafts[item.key] !== undefined
                          ? configDrafts[item.key]
                          : String(item.value);

                      let isValid = true;
                      let parsedValue: boolean | number | string = rawDraft;
                      let validationHint = '';

                      if (item.type === 'integer') {
                        const num = Number(rawDraft);
                        if (rawDraft.trim() === '' || !Number.isFinite(num) || !Number.isInteger(num)) {
                          isValid = false;
                          validationHint = 'Must be an integer';
                        } else if (item.min !== undefined && num < item.min) {
                          isValid = false;
                          validationHint = `Min ${item.min}`;
                        } else if (item.max !== undefined && num > item.max) {
                          isValid = false;
                          validationHint = `Max ${item.max}`;
                        } else {
                          parsedValue = num;
                        }
                      } else if (item.type === 'float') {
                        const num = Number(rawDraft);
                        if (rawDraft.trim() === '' || !Number.isFinite(num)) {
                          isValid = false;
                          validationHint = 'Must be a number';
                        } else if (item.min !== undefined && num < item.min) {
                          isValid = false;
                          validationHint = `Min ${item.min}`;
                        } else if (item.max !== undefined && num > item.max) {
                          isValid = false;
                          validationHint = `Max ${item.max}`;
                        } else {
                          parsedValue = num;
                        }
                      } else if (item.type === 'string') {
                        if (item.maxLength !== undefined && rawDraft.length > item.maxLength) {
                          isValid = false;
                          validationHint = `Max ${item.maxLength} chars`;
                        } else {
                          parsedValue = rawDraft;
                        }
                      }

                      const isDirty =
                        item.type !== 'boolean' &&
                        configDrafts[item.key] !== undefined &&
                        (!isValid || parsedValue !== item.value);

                      return (
                        <div
                          key={item.key}
                          className="rounded-xl border p-4 flex flex-col md:flex-row md:items-center justify-between gap-3.5 text-xs"
                          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
                        >
                          <div className="min-w-0 space-y-1 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-[13px]" style={{ color: 'var(--text-primary)' }}>
                                {item.label}
                              </span>
                              <code
                                className="px-1.5 py-0.5 rounded text-[10.5px] font-mono"
                                style={{
                                  backgroundColor: 'var(--bg-chrome)',
                                  color: 'var(--text-secondary)',
                                }}
                              >
                                {item.key}
                              </code>
                              <span
                                className="px-1.5 py-0.5 rounded text-[10px] font-mono uppercase tracking-wide"
                                style={{
                                  backgroundColor: 'var(--bg-chrome)',
                                  color: 'var(--text-muted)',
                                }}
                              >
                                {item.type}
                              </span>
                              {item.isOverridden && (
                                <span
                                  className="px-1.5 py-0.5 rounded text-[10px] font-semibold"
                                  style={{
                                    backgroundColor: 'var(--accent-subtle)',
                                    color: 'var(--accent)',
                                  }}
                                >
                                  Overridden
                                </span>
                              )}
                            </div>

                            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                              {item.description}
                            </p>

                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              <span>
                                Default:{' '}
                                <span className="font-mono">
                                  {item.type === 'string'
                                    ? item.defaultValue === ''
                                      ? '(empty)'
                                      : JSON.stringify(item.defaultValue)
                                    : String(item.defaultValue)}
                                </span>
                              </span>
                              {(item.min !== undefined || item.max !== undefined) && (
                                <>
                                  <span>·</span>
                                  <span>
                                    Range: {item.min ?? '−∞'} to {item.max ?? '∞'}
                                  </span>
                                </>
                              )}
                              {item.updatedAt && item.updatedByEmail && (
                                <>
                                  <span>·</span>
                                  <span title={new Date(item.updatedAt).toLocaleString()}>
                                    Updated {formatRelativeTime(item.updatedAt)} by {item.updatedByEmail}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0 md:justify-end">
                            {item.type === 'boolean' ? (
                              <button
                                type="button"
                                role="switch"
                                aria-checked={Boolean(item.value)}
                                disabled={isSaving}
                                onClick={() => void handleSaveConfigValue(item, !Boolean(item.value))}
                                className="touch-action-btn inline-flex items-center gap-2 px-2.5 py-1.5 rounded-md border text-xs font-medium cursor-pointer disabled:opacity-50"
                                style={{
                                  backgroundColor: item.value ? 'var(--accent-subtle)' : 'var(--bg-canvas)',
                                  borderColor: item.value ? 'var(--accent)' : 'var(--border-strong)',
                                  color: item.value ? 'var(--accent)' : 'var(--text-secondary)',
                                }}
                              >
                                <span
                                  className="relative inline-flex h-4 w-7 items-center rounded-full transition-colors"
                                  style={{
                                    backgroundColor: item.value ? 'var(--accent)' : 'var(--border-strong)',
                                  }}
                                >
                                  <span
                                    className="inline-block h-3 w-3 transform rounded-full bg-white transition-transform"
                                    style={{
                                      transform: item.value ? 'translateX(14px)' : 'translateX(2px)',
                                    }}
                                  />
                                </span>
                                <span className="font-mono text-[11px] w-9 text-left">
                                  {item.value ? 'true' : 'false'}
                                </span>
                              </button>
                            ) : (
                              <div className="flex flex-col items-end gap-1 w-full md:w-auto">
                                <div className="flex items-center gap-1.5 w-full md:w-auto">
                                  <input
                                    type={item.type === 'string' ? 'text' : 'number'}
                                    step={item.type === 'integer' ? 1 : item.type === 'float' ? 'any' : undefined}
                                    min={item.min}
                                    max={item.max}
                                    maxLength={item.maxLength}
                                    disabled={isSaving}
                                    value={rawDraft}
                                    aria-label={item.label}
                                    onChange={(e) =>
                                      setConfigDrafts((prev) => ({
                                        ...prev,
                                        [item.key]: e.target.value,
                                      }))
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' && isDirty && isValid) {
                                        e.preventDefault();
                                        void handleSaveConfigValue(item, parsedValue);
                                      } else if (e.key === 'Escape') {
                                        setConfigDrafts((prev) => {
                                          const copy = { ...prev };
                                          delete copy[item.key];
                                          return copy;
                                        });
                                      }
                                    }}
                                    className={`min-h-9 md:min-h-0 px-2.5 py-1.5 rounded-md border text-xs outline-none ${
                                      item.type === 'string'
                                        ? 'flex-1 md:w-64'
                                        : 'w-28 text-right tabular-nums'
                                    }`}
                                    style={{
                                      backgroundColor: 'var(--bg-canvas)',
                                      borderColor: !isValid
                                        ? 'var(--danger)'
                                        : isDirty
                                        ? 'var(--accent)'
                                        : 'var(--border-strong)',
                                      color: 'var(--text-primary)',
                                    }}
                                  />
                                  {isDirty && (
                                    <button
                                      type="button"
                                      disabled={!isValid || isSaving}
                                      onClick={() => void handleSaveConfigValue(item, parsedValue)}
                                      className="touch-action-btn inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium text-white cursor-pointer disabled:opacity-40"
                                      style={{ backgroundColor: 'var(--accent)' }}
                                    >
                                      {isSaving && <Loader2 className="w-3 h-3 animate-spin" />}
                                      <span>Save</span>
                                    </button>
                                  )}
                                </div>
                                {!isValid && validationHint && (
                                  <span className="text-[11px]" style={{ color: 'var(--danger)' }}>
                                    {validationHint}
                                  </span>
                                )}
                              </div>
                            )}

                            {item.isOverridden && (
                              <button
                                type="button"
                                disabled={isSaving}
                                onClick={() => void handleResetConfig(item)}
                                title="Reset to code default"
                                aria-label={`Reset ${item.key} to default`}
                                className="touch-icon-btn p-1.5 rounded-md border hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-40"
                                style={{
                                  borderColor: 'var(--border-strong)',
                                  color: 'var(--text-muted)',
                                }}
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
            </div>
          );
        })()}

        {/* SUPPORT INBOX TAB */}
        {tab === 'support' && (
          <AdminSupportPanel
            refreshSignal={supportRefreshSignal}
            onCountsChange={(counts) => setSupportOpenCount(counts.open)}
            onInspectUserEmail={(email) => {
              setUserQuery(email);
              setPlanFilter('');
              selectTab('users');
            }}
            onToast={onToast}
          />
        )}

        {/* AUDIT TRAIL TAB */}
        {tab === 'audit' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold">Admin Audit Trail</h2>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  Immutable record of every admin write action across users, feeds, and maintenance jobs.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <div
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs sm:w-72"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-strong)' }}
                >
                  <Search className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                  <input
                    type="text"
                    value={auditQuery}
                    onChange={(e) => setAuditQuery(e.target.value)}
                    placeholder="Filter by actor, target, action…"
                    className="flex-1 bg-transparent outline-none min-w-0"
                    style={{ color: 'var(--text-primary)' }}
                  />
                </div>
                <select
                  value={auditTargetFilter}
                  onChange={(e) => setAuditTargetFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-md border text-xs font-medium outline-none cursor-pointer"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <option value="">All categories</option>
                  <option value="user">Users</option>
                  <option value="feed">Feeds</option>
                  <option value="config">Config</option>
                  <option value="support">Support</option>
                  <option value="system">System</option>
                </select>
              </div>
            </div>

            <div
              className="rounded-xl border overflow-hidden"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
            >
              {loadingAudit && auditLogs.length === 0 ? (
                <div className="py-12 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                  <Loader2 className="w-4 h-4 animate-spin inline-block mr-2" />
                  Loading audit trail…
                </div>
              ) : auditLogs.length === 0 ? (
                <div className="py-12 px-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                  No admin actions recorded yet matching your filter.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[960px] border-collapse text-left text-xs">
                    <thead>
                      <tr
                        className="border-b uppercase tracking-wider text-[11px]"
                        style={{
                          backgroundColor: 'var(--bg-chrome)',
                          borderColor: 'var(--border)',
                          color: 'var(--text-muted)',
                        }}
                      >
                        <th className="py-2.5 px-4 font-semibold whitespace-nowrap">When</th>
                        <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Action</th>
                        <th className="py-2.5 px-3 font-semibold">Summary</th>
                        <th className="py-2.5 px-3 font-semibold">Details</th>
                        <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Actor</th>
                        <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Target</th>
                        <th className="py-2.5 px-4 font-semibold text-right whitespace-nowrap">Notes</th>
                      </tr>
                    </thead>
                    <tbody>
                      {auditLogs.map((entry) => {
                        const isDanger = entry.action === 'user.deleted' || entry.action === 'user.sessions_revoked';
                        const isUserChange = entry.targetType === 'user' && !isDanger;
                        const detailPairs = Object.entries(entry.details || {});
                        const notes = entry.notes ?? [];
                        const isComposerOpen = openNoteEntryId === entry.id;
                        const isSavingNote = savingNoteEntryId === entry.id;
                        const hasSubRow = notes.length > 0 || isComposerOpen;

                        return (
                          <React.Fragment key={entry.id}>
                            <tr
                              className="border-t align-top hover:bg-[var(--bg-hover)]/40"
                              style={{ borderColor: 'var(--border)' }}
                            >
                              <td
                                className="py-3 px-4 whitespace-nowrap tabular-nums"
                                style={{ color: 'var(--text-muted)' }}
                                title={new Date(entry.createdAt).toLocaleString()}
                              >
                                <div className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                                  {formatRelativeTime(entry.createdAt)}
                                </div>
                                <div className="text-[10.5px] opacity-80">
                                  {new Date(entry.createdAt).toLocaleTimeString([], {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </div>
                              </td>

                              <td className="py-3 px-3 whitespace-nowrap">
                                <span
                                  className="px-1.5 py-0.5 rounded font-mono text-[10.5px] font-medium inline-block"
                                  style={{
                                    backgroundColor: isDanger
                                      ? 'rgba(220, 38, 38, 0.1)'
                                      : isUserChange
                                      ? 'var(--accent-subtle)'
                                      : 'var(--bg-chrome)',
                                    color: isDanger
                                      ? 'var(--danger)'
                                      : isUserChange
                                      ? 'var(--accent)'
                                      : 'var(--text-secondary)',
                                  }}
                                >
                                  {entry.action}
                                </span>
                              </td>

                              <td className="py-3 px-3 font-medium" style={{ color: 'var(--text-primary)' }}>
                                {entry.summary}
                              </td>

                              <td className="py-3 px-3">
                                {detailPairs.length > 0 ? (
                                  <div className="flex flex-wrap gap-1.5">
                                    {detailPairs.map(([key, val]) => {
                                      const formatted =
                                        val &&
                                        typeof val === 'object' &&
                                        'from' in (val as Record<string, unknown>) &&
                                        'to' in (val as Record<string, unknown>)
                                          ? `${key}: ${String((val as Record<string, unknown>).from)} → ${String((val as Record<string, unknown>).to)}`
                                          : `${key}: ${typeof val === 'object' ? JSON.stringify(val) : String(val)}`;
                                      return (
                                        <span
                                          key={key}
                                          className="px-1.5 py-0.5 rounded text-[10.5px] font-mono"
                                          style={{
                                            backgroundColor: 'var(--bg-chrome)',
                                            color: 'var(--text-secondary)',
                                          }}
                                        >
                                          {formatted}
                                        </span>
                                      );
                                    })}
                                  </div>
                                ) : (
                                  <span style={{ color: 'var(--text-muted)' }}>—</span>
                                )}
                              </td>

                              <td
                                className="py-3 px-3 whitespace-nowrap"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                {entry.actorEmail}
                              </td>

                              <td
                                className="py-3 px-3 max-w-[280px] truncate"
                                style={{ color: 'var(--text-muted)' }}
                                title={entry.targetLabel ?? undefined}
                              >
                                {entry.targetLabel || '—'}
                              </td>

                              <td className="py-3 px-4 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isComposerOpen) {
                                      setOpenNoteEntryId(null);
                                      setNoteDraft('');
                                    } else {
                                      setOpenNoteEntryId(entry.id);
                                      setNoteDraft('');
                                    }
                                  }}
                                  className="touch-action-btn inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium cursor-pointer transition-colors"
                                  style={{
                                    backgroundColor: isComposerOpen ? 'var(--accent-subtle)' : 'var(--bg-surface)',
                                    borderColor: isComposerOpen ? 'var(--accent)' : 'var(--border-strong)',
                                    color: isComposerOpen ? 'var(--accent)' : 'var(--text-secondary)',
                                  }}
                                >
                                  <MessageSquarePlus className="w-3.5 h-3.5 shrink-0" />
                                  <span>Add note</span>
                                  {notes.length > 0 && (
                                    <span className="opacity-75 tabular-nums">({notes.length})</span>
                                  )}
                                </button>
                              </td>
                            </tr>

                            {hasSubRow && (
                              <tr style={{ backgroundColor: 'var(--bg-surface)' }}>
                                <td colSpan={7} className="pt-0 pb-3.5 px-4">
                                  <div
                                    className="pl-3.5 border-l-2 space-y-2 max-w-4xl"
                                    style={{ borderColor: 'var(--border-strong)' }}
                                  >
                                    {notes.map((n) => (
                                      <div
                                        key={n.id}
                                        className="rounded-lg px-3 py-2 space-y-1"
                                        style={{ backgroundColor: 'var(--bg-chrome)' }}
                                      >
                                        <div
                                          className="flex flex-wrap items-center justify-between gap-2 text-[11px]"
                                          style={{ color: 'var(--text-muted)' }}
                                        >
                                          <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                                            {n.authorEmail}
                                          </span>
                                          <span
                                            className="tabular-nums text-[10.5px]"
                                            title={new Date(n.createdAt).toLocaleString()}
                                          >
                                            {formatRelativeTime(n.createdAt)}
                                          </span>
                                        </div>
                                        <p
                                          className="text-xs whitespace-pre-wrap break-words"
                                          style={{ color: 'var(--text-secondary)' }}
                                        >
                                          {n.note}
                                        </p>
                                      </div>
                                    ))}

                                    {isComposerOpen && (
                                      <form
                                        onSubmit={(e) => {
                                          e.preventDefault();
                                          void handleAddAuditNote(entry.id);
                                        }}
                                        className="rounded-lg border p-2.5 space-y-2"
                                        style={{
                                          backgroundColor: 'var(--bg-chrome)',
                                          borderColor: 'var(--border-strong)',
                                        }}
                                      >
                                        <textarea
                                          value={noteDraft}
                                          onChange={(e) => setNoteDraft(e.target.value)}
                                          onKeyDown={(e) => {
                                            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                                              e.preventDefault();
                                              void handleAddAuditNote(entry.id);
                                            } else if (e.key === 'Escape') {
                                              setOpenNoteEntryId(null);
                                              setNoteDraft('');
                                            }
                                          }}
                                          rows={2}
                                          maxLength={MAX_AUDIT_NOTE_LENGTH}
                                          placeholder="Add context or follow-up note for this audit entry…"
                                          autoFocus
                                          disabled={isSavingNote}
                                          className="w-full rounded-md border px-2.5 py-1.5 text-xs outline-none resize-y"
                                          style={{
                                            backgroundColor: 'var(--bg-surface)',
                                            borderColor: 'var(--border-strong)',
                                            color: 'var(--text-primary)',
                                          }}
                                        />
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                          <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                            Author: {user.email}
                                            {noteDraft.length > 1500 && (
                                              <span className="ml-2 tabular-nums">
                                                ({noteDraft.length}/{MAX_AUDIT_NOTE_LENGTH})
                                              </span>
                                            )}
                                          </span>
                                          <div className="flex items-center gap-1.5">
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setOpenNoteEntryId(null);
                                                setNoteDraft('');
                                              }}
                                              disabled={isSavingNote}
                                              className="touch-action-btn px-2.5 py-1 rounded-md border text-[11px] font-medium cursor-pointer"
                                              style={{
                                                backgroundColor: 'var(--bg-surface)',
                                                borderColor: 'var(--border-strong)',
                                                color: 'var(--text-secondary)',
                                              }}
                                            >
                                              Cancel
                                            </button>
                                            <button
                                              type="submit"
                                              disabled={isSavingNote || !noteDraft.trim()}
                                              className="touch-action-btn inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer disabled:opacity-50"
                                              style={{
                                                backgroundColor: 'var(--accent)',
                                                color: '#ffffff',
                                              }}
                                            >
                                              {isSavingNote && <Loader2 className="w-3 h-3 animate-spin" />}
                                              <span>Save note</span>
                                            </button>
                                          </div>
                                        </div>
                                      </form>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
        </div>
      </main>

      {planDialogUser && (() => {
        const parsedDiscount = planDialogDiscount.trim() === '' ? 0 : Number(planDialogDiscount);
        const isDiscountValid =
          Number.isFinite(parsedDiscount) && parsedDiscount >= 0 && parsedDiscount <= 100;
        const normalizedDiscount = isDiscountValid ? normalizeDiscountPercent(parsedDiscount) : 0;
        const hasChanges =
          planDialogTier !== planDialogUser.plan || normalizedDiscount !== planDialogUser.discountPercent;
        const isSaving = busyAction === `plan-dialog:${planDialogUser.id}`;
        const canSubmit =
          !isSaving && isDiscountValid && hasChanges && planDialogJustification.trim().length > 0;
        const previewAnnual = computeDiscountedAnnualPrice(planDialogTier, normalizedDiscount);

        const planOptions: Array<{ id: PlanTier; name: string; price: string; desc: string }> = [
          { id: 'free', name: 'Free', price: '$0/yr', desc: 'Up to 50 feeds, 30-day archive' },
          { id: 'plus', name: 'Plus', price: '$48/yr ($4/mo)', desc: 'Up to 250 feeds, 1-year archive' },
          { id: 'pro', name: 'Pro', price: '$89/yr ($7.42/mo)', desc: 'Up to 1,000 feeds, unlimited archive' },
        ];

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50"
            role="dialog"
            aria-modal="true"
            aria-labelledby="admin-plan-dialog-title"
            onClick={(e) => {
              if (e.target === e.currentTarget) closePlanDialog();
            }}
          >
            <div
              className="w-full max-w-md rounded-xl border shadow-xl overflow-hidden"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-strong)' }}
            >
              <div
                className="flex items-start justify-between gap-3 px-4 py-3.5 border-b"
                style={{ borderColor: 'var(--border)' }}
              >
                <div className="min-w-0">
                  <h2 id="admin-plan-dialog-title" className="text-sm font-semibold">
                    Change Plan &amp; Discount
                  </h2>
                  <p className="text-xs truncate mt-0.5" style={{ color: 'var(--text-muted)' }}>
                    {planDialogUser.username} · {planDialogUser.email}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closePlanDialog}
                  disabled={isSaving}
                  aria-label="Close dialog"
                  className="touch-icon-btn p-1 rounded hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-40"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={(e) => void handleSubmitPlanDialog(e)} className="p-4 space-y-4">
                <fieldset className="space-y-2">
                  <legend className="text-xs font-semibold mb-1.5" style={{ color: 'var(--text-primary)' }}>
                    Plan
                  </legend>
                  <div className="space-y-1.5">
                    {planOptions.map((opt) => {
                      const selected = planDialogTier === opt.id;
                      return (
                        <label
                          key={opt.id}
                          className="flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer transition-colors"
                          style={{
                            backgroundColor: selected ? 'var(--accent-subtle)' : 'var(--bg-canvas)',
                            borderColor: selected ? 'var(--accent)' : 'var(--border-strong)',
                          }}
                        >
                          <input
                            type="radio"
                            name="admin-user-plan"
                            value={opt.id}
                            checked={selected}
                            disabled={isSaving}
                            onChange={() => setPlanDialogTier(opt.id)}
                            className="mt-0.5 accent-[var(--accent)] cursor-pointer"
                          />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                                {opt.name}
                              </span>
                              <span className="tabular-nums font-medium" style={{ color: 'var(--text-secondary)' }}>
                                {opt.price}
                              </span>
                            </div>
                            <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                              {opt.desc}
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </fieldset>

                <div className="space-y-1.5">
                  <label
                    htmlFor="admin-plan-discount-input"
                    className="block text-xs font-semibold"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    Discount (%)
                  </label>
                  <div className="flex items-center gap-3">
                    <div
                      className="inline-flex items-center rounded-md border overflow-hidden"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: isDiscountValid ? 'var(--border-strong)' : 'var(--danger)',
                      }}
                    >
                      <input
                        id="admin-plan-discount-input"
                        type="number"
                        inputMode="numeric"
                        min={0}
                        max={100}
                        step={1}
                        disabled={isSaving}
                        value={planDialogDiscount}
                        onChange={(e) => setPlanDialogDiscount(e.target.value)}
                        className="w-20 min-h-9 md:min-h-0 px-2.5 py-1.5 text-xs text-right tabular-nums bg-transparent outline-none"
                        style={{ color: 'var(--text-primary)' }}
                      />
                      <span className="pr-2.5 text-xs select-none" style={{ color: 'var(--text-muted)' }}>
                        %
                      </span>
                    </div>
                    <span className="text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      {!isDiscountValid ? (
                        <span style={{ color: 'var(--danger)' }}>Enter 0–100</span>
                      ) : planDialogTier === 'free' ? (
                        normalizedDiscount > 0 ? `${normalizedDiscount}% off on upgrade` : 'Free ($0/yr)'
                      ) : normalizedDiscount === 100 ? (
                        'Comped ($0.00/yr)'
                      ) : (
                        `Effective: ${formatUsd(previewAnnual)}/yr`
                      )}
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="admin-plan-justification"
                    className="block text-xs font-semibold"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    Justification <span style={{ color: 'var(--danger)' }}>*</span>
                  </label>
                  <textarea
                    id="admin-plan-justification"
                    required
                    rows={3}
                    maxLength={MAX_AUDIT_NOTE_LENGTH}
                    disabled={isSaving}
                    value={planDialogJustification}
                    onChange={(e) => setPlanDialogJustification(e.target.value)}
                    placeholder="Why is this user's plan or discount being changed?"
                    className="w-full rounded-md border px-2.5 py-2 text-xs outline-none resize-y focus:border-[var(--accent)]"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    Saved automatically to the Audit Trail notes under {user.email}.
                  </p>
                </div>

                <div
                  className="flex items-center justify-end gap-2 pt-2 border-t"
                  style={{ borderColor: 'var(--border)' }}
                >
                  <button
                    type="button"
                    onClick={closePlanDialog}
                    disabled={isSaving}
                    className="touch-action-btn px-3 py-1.5 rounded-md border text-xs font-medium cursor-pointer disabled:opacity-40"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={!canSubmit}
                    className="touch-action-btn inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-medium cursor-pointer disabled:opacity-40"
                    style={{
                      backgroundColor: 'var(--accent)',
                      color: '#ffffff',
                    }}
                  >
                    {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Apply changes</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
