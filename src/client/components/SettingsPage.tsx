import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  AtSign,
  BookOpen,
  Check,
  Copy,
  Database,
  Download,
  Folder as FolderIcon,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  Minus,
  Monitor,
  Moon,
  Plus,
  RefreshCw,
  Settings,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  User as UserIcon,
  WifiOff,
} from 'lucide-react';
import {
  getPlanLimits,
  type FontFamily,
  type ListDensity,
  type PlanTier,
  type PlanUsage,
  type SidebarSnapshot,
  type ThemeMode,
  type User,
  type UserPreferences,
  type ViewMode,
} from '../../shared/types';
import { VIEW_LABELS } from '../../shared/shortcuts';
import { ShellThemePicker } from './ShellThemePicker';
import { LibrarySettingsPanel } from './LibrarySettingsPanel';
import { NewsletterSettingsPanel } from './NewsletterSettingsPanel';
import { api } from '../api';
import { formatRelativeTime } from '../utils/format';
import { buildSettingsUrl, parseSettingsTab, type SettingsTab } from '../utils/router';

interface SettingsPageProps {
  user: User;
  isDemoMode: boolean;
  preferences: UserPreferences;
  sidebar: SidebarSnapshot;
  sidebarCollapsed?: boolean;
  devPlanSwitchEnabled: boolean;
  offlineCachedCount: number;
  offlinePendingCount: number;
  offlineLastSyncedAt: number | null;
  syncingOffline: boolean;
  onSyncOffline: () => void;
  onClearOfflineCache: () => Promise<void>;
  onUpdatePreferences: (patch: Partial<UserPreferences>) => void;
  onSidebarUpdated: (next: SidebarSnapshot) => void;
  onOpenAddFeed: () => void;
  onOpenFeed?: (feedId: string) => void;
  onUserUpdated: (user: User) => void;
  onSwitchDevPlan: (plan: PlanTier) => Promise<void>;
  onOpenPricing: () => void;
  onOpenPublicProfile: (handle: string) => void;
  onLogout: () => void;
  onAccountDeleted: () => void;
  onBackToReader: () => void;
  onToast: (message: string) => void;
}

const NAV_GROUPS: Array<{
  id: SettingsTab;
  label: string;
  description: string;
  Icon: React.FC<{ className?: string; style?: React.CSSProperties }>;
}> = [
  {
    id: 'reading',
    label: 'Reading & Display',
    description: 'Theme, layout, typography & read behavior',
    Icon: BookOpen,
  },
  {
    id: 'feeds',
    label: 'Feeds, Folders & Tags',
    description: 'Organize feeds, folder emojis & tags',
    Icon: FolderIcon,
  },
  {
    id: 'newsletters',
    label: 'Newsletters',
    description: 'Dedicated email-to-RSS addresses',
    Icon: Mail,
  },
  {
    id: 'account',
    label: 'Account & Security',
    description: 'Display name, email & password',
    Icon: UserIcon,
  },
  {
    id: 'plan',
    label: 'Plan & Usage',
    description: 'Subscription tier & account limits',
    Icon: Sparkles,
  },
  {
    id: 'sync',
    label: 'Offline & Sync',
    description: 'Offline cache & third-party RSS apps',
    Icon: WifiOff,
  },
  {
    id: 'data',
    label: 'Data & Export',
    description: 'OPML export & session controls',
    Icon: Database,
  },
];

export const SettingsPage: React.FC<SettingsPageProps> = ({
  user,
  isDemoMode,
  preferences,
  sidebar,
  sidebarCollapsed = false,
  devPlanSwitchEnabled,
  offlineCachedCount,
  offlinePendingCount,
  offlineLastSyncedAt,
  syncingOffline,
  onSyncOffline,
  onClearOfflineCache,
  onUpdatePreferences,
  onSidebarUpdated,
  onOpenAddFeed,
  onOpenFeed,
  onUserUpdated,
  onSwitchDevPlan,
  onOpenPricing,
  onOpenPublicProfile,
  onLogout,
  onAccountDeleted,
  onBackToReader,
  onToast,
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTab>(() =>
    typeof window !== 'undefined' ? parseSettingsTab(window.location.pathname) : 'reading'
  );
  const [usage, setUsage] = useState<PlanUsage | null>(null);
  const [switchingPlan, setSwitchingPlan] = useState(false);

  // Account profile form state
  const [usernameInput, setUsernameInput] = useState(user.username);
  const [emailInput, setEmailInput] = useState(user.email);
  const [emailConfirmPassword, setEmailConfirmPassword] = useState('');
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSuccess, setProfileSuccess] = useState<string | null>(null);

  // Public profile (@handle) form state
  const [handleInput, setHandleInput] = useState(user.handle || '');
  const [bioInput, setBioInput] = useState(user.bio || '');
  const [profilePublic, setProfilePublic] = useState(user.profilePublic);
  const [profileShowBlogroll, setProfileShowBlogroll] = useState(user.profileShowBlogroll);
  const [profileShowStarred, setProfileShowStarred] = useState(user.profileShowStarred);
  const [profileShowStats, setProfileShowStats] = useState(user.profileShowStats);
  const [publicProfileSaving, setPublicProfileSaving] = useState(false);
  const [publicProfileError, setPublicProfileError] = useState<string | null>(null);
  const [publicProfileSuccess, setPublicProfileSuccess] = useState<string | null>(null);

  // Password form state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  // Permanent account deletion state
  const [deleteExpanded, setDeleteExpanded] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Third-party API sync state (Google Reader & Fever)
  const [fever, setFever] = useState<{
    enabled: boolean;
    allowed: boolean;
    endpointUrl: string;
    greaderEndpointUrl?: string;
    email: string;
  } | null>(null);
  const [generatedPassword, setGeneratedPassword] = useState<string | null>(null);
  const [feverBusy, setFeverBusy] = useState(false);
  const [feverError, setFeverError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<'greader' | 'url' | 'email' | 'password' | null>(null);

  const limits = getPlanLimits(user.plan);
  const isDesktop =
    typeof window === 'undefined' || window.matchMedia('(min-width: 768px)').matches;
  const [systemDark, setSystemDark] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)').matches : false
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setSystemDark(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const resolvedColorMode: 'light' | 'dark' =
    preferences.theme === 'dark' || (preferences.theme === 'system' && systemDark)
      ? 'dark'
      : 'light';

  useEffect(() => {
    setUsernameInput(user.username);
    setEmailInput(user.email);
    setHandleInput(user.handle || '');
    setBioInput(user.bio || '');
    setProfilePublic(user.profilePublic);
    setProfileShowBlogroll(user.profileShowBlogroll);
    setProfileShowStarred(user.profileShowStarred);
    setProfileShowStats(user.profileShowStats);
  }, [
    user.username,
    user.email,
    user.handle,
    user.bio,
    user.profilePublic,
    user.profileShowBlogroll,
    user.profileShowStarred,
    user.profileShowStats,
  ]);

  useEffect(() => {
    const onPopState = () => {
      setActiveTab(parseSettingsTab(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('[data-ui-group="overlay"]')) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      onBackToReader();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onBackToReader]);

  useEffect(() => {
    void user.plan;
    void user.email;
    void api
      .getUsage()
      .then((res) => setUsage(res.usage))
      .catch(() => {});
    void api
      .getFeverConfig()
      .then((res) => setFever(res))
      .catch(() => {});
  }, [user.plan, user.email]);

  const selectTab = (tab: SettingsTab) => {
    setActiveTab(tab);
    const nextUrl = buildSettingsUrl(tab);
    if (typeof window !== 'undefined' && window.location.pathname !== nextUrl) {
      window.history.pushState(null, '', nextUrl);
    }
  };

  const normalizedEmailInput = emailInput.trim().toLowerCase();
  const emailChanged = normalizedEmailInput !== user.email.toLowerCase();
  const profileDirty = usernameInput.trim() !== user.username || emailChanged;

  const normalizedHandleInput = handleInput.trim().replace(/^@+/, '').toLowerCase();
  const publicProfileDirty =
    (normalizedHandleInput || null) !== (user.handle || null) ||
    (bioInput.trim() || null) !== (user.bio || null) ||
    profilePublic !== user.profilePublic ||
    profileShowBlogroll !== user.profileShowBlogroll ||
    profileShowStarred !== user.profileShowStarred ||
    profileShowStats !== user.profileShowStats;

  const handleSavePublicProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isDemoMode || publicProfileSaving || !publicProfileDirty) return;
    setPublicProfileError(null);
    setPublicProfileSuccess(null);
    setPublicProfileSaving(true);
    try {
      const res = await api.updatePublicProfile({
        handle: normalizedHandleInput || null,
        bio: bioInput.trim() || null,
        profilePublic,
        profileShowBlogroll,
        profileShowStarred,
        profileShowStats,
      });
      onUserUpdated(res.user);
      setPublicProfileSuccess(
        res.user.handle
          ? `Public profile saved. Your page is at /u/${res.user.handle}.`
          : 'Public profile settings saved.'
      );
      onToast('Public profile saved');
    } catch (err) {
      setPublicProfileError(
        err instanceof Error ? err.message : 'Could not update public profile.'
      );
    } finally {
      setPublicProfileSaving(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isDemoMode || profileSaving || !profileDirty) return;
    setProfileError(null);
    setProfileSuccess(null);

    const trimmedName = usernameInput.trim();
    if (trimmedName.length < 2 || trimmedName.length > 40) {
      setProfileError('Display name must be between 2 and 40 characters.');
      return;
    }
    if (emailChanged && !emailConfirmPassword) {
      setProfileError('Enter your current password to confirm your new email address.');
      return;
    }

    setProfileSaving(true);
    try {
      const res = await api.updateProfile({
        username: trimmedName,
        email: normalizedEmailInput,
        currentPassword: emailChanged ? emailConfirmPassword : undefined,
      });
      onUserUpdated(res.user);
      setEmailConfirmPassword('');
      const msg = res.feverReset
        ? 'Profile updated. Your Fever API password was reset for security — generate a new one in Offline & Sync.'
        : 'Profile updated.';
      setProfileSuccess(msg);
      onToast('Profile updated');
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Could not update profile.');
    } finally {
      setProfileSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isDemoMode || passwordSaving) return;
    setPasswordError(null);
    setPasswordSuccess(null);

    if (!currentPassword) {
      setPasswordError('Please enter your current password.');
      return;
    }
    if (newPassword.length < 8) {
      setPasswordError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordError('New password and confirmation do not match.');
      return;
    }

    setPasswordSaving(true);
    try {
      await api.changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPasswordSuccess('Password updated. Other signed-in devices have been logged out.');
      onToast('Password updated');
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : 'Could not update password.');
    } finally {
      setPasswordSaving(false);
    }
  };

  const copyValue = async (key: 'greader' | 'url' | 'email' | 'password', value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  const handleGenerateFever = async () => {
    setFeverBusy(true);
    setFeverError(null);
    try {
      const res = await api.enableFeverSync();
      setFever({
        enabled: res.enabled,
        allowed: res.allowed,
        endpointUrl: res.endpointUrl,
        greaderEndpointUrl: res.greaderEndpointUrl,
        email: res.email,
      });
      setGeneratedPassword(res.password);
    } catch (err) {
      setFeverError((err as Error).message || 'Could not generate API password');
    } finally {
      setFeverBusy(false);
    }
  };

  const handleDisableFever = async () => {
    setFeverBusy(true);
    setFeverError(null);
    try {
      await api.disableFeverSync();
      setFever((prev) => (prev ? { ...prev, enabled: false } : prev));
      setGeneratedPassword(null);
    } catch (err) {
      setFeverError((err as Error).message || 'Could not disable Fever API');
    } finally {
      setFeverBusy(false);
    }
  };

  const handleDevPlanChange = async (nextPlan: PlanTier) => {
    if (nextPlan === user.plan || switchingPlan) return;
    setSwitchingPlan(true);
    try {
      await onSwitchDevPlan(nextPlan);
    } finally {
      setSwitchingPlan(false);
    }
  };

  const renderUsageMeter = (label: string, used: number, max: number | null) => {
    const pct = max === null ? 0 : Math.min(100, Math.round((used / Math.max(1, max)) * 100));
    const over = max !== null && used >= max;
    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs">
          <span style={{ color: 'var(--text-secondary)' }}>{label}</span>
          <span
            className="font-medium tabular-nums"
            style={{ color: over ? 'var(--danger)' : 'var(--text-primary)' }}
          >
            {used.toLocaleString()} / {max === null ? 'Unlimited' : max.toLocaleString()}
          </span>
        </div>
        {max !== null && (
          <div
            className="h-1.5 rounded-full overflow-hidden"
            style={{ backgroundColor: 'var(--bg-hover)' }}
          >
            <div
              className="h-full rounded-full transition-all"
              style={{
                width: `${pct}%`,
                backgroundColor: over ? 'var(--danger)' : 'var(--accent)',
              }}
            />
          </div>
        )}
      </div>
    );
  };

  const currentGroup = NAV_GROUPS.find((g) => g.id === activeTab) ?? NAV_GROUPS[0];

  return (
    <div
      className="flex-1 flex min-w-0 h-full overflow-hidden"
      style={{ backgroundColor: 'transparent', color: 'var(--text-primary)' }}
    >
      {/* Desktop translucent Settings Sidebar with smooth slide-collapse motion */}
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
              <Settings className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
              <span className="font-semibold text-[15px] tracking-tight truncate">Settings</span>
            </div>
          </div>

          <nav
            aria-label="Settings sections"
            className="flex-1 overflow-y-auto px-2 py-2.5 space-y-0.5"
          >
            {NAV_GROUPS.map(({ id, label, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => selectTab(id)}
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
            className="border-t px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs shrink-0"
            style={{ borderColor: 'var(--border)' }}
          >
            <span className="truncate font-medium" style={{ color: 'var(--text-secondary)' }}>
              {user.username}
            </span>
            <span
              className="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide shrink-0"
              style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}
            >
              {limits.name}
            </span>
          </div>
          </aside>
        </div>
      </div>

      {/* Main Area: aligned h-12 Stream Header + scrollable settings canvas */}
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
          <div className="h-12 px-3 sm:px-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={onBackToReader}
                title="Back to reader (Esc)"
                className="md:hidden touch-icon-btn p-2 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer shrink-0"
                style={{ color: 'var(--text-secondary)' }}
                aria-label="Back to reader"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <h1 className="text-[15px] sm:text-base font-semibold tracking-tight truncate">
                {currentGroup.label}
              </h1>
              <span
                className="hidden lg:inline text-xs truncate"
                style={{ color: 'var(--text-muted)' }}
              >
                · {currentGroup.description}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {user.handle && (
                <button
                  type="button"
                  onClick={() => onOpenPublicProfile(user.handle!)}
                  className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-medium hover:bg-[var(--bg-hover)] cursor-pointer"
                  style={{
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <AtSign className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                  <span>{user.handle}</span>
                </button>
              )}
            </div>
          </div>

          {/* Mobile horizontal group tabs */}
          <nav
            aria-label="Settings sections"
            className="md:hidden border-t overflow-x-auto no-scrollbar"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-chrome)' }}
          >
            <div className="flex items-center gap-1 px-2.5 py-1.5 min-w-max">
              {NAV_GROUPS.map(({ id, label, Icon }) => {
                const active = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => selectTab(id)}
                    className="touch-action-btn px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--accent-subtle)' : 'transparent',
                      color: active ? 'var(--accent)' : 'var(--text-secondary)',
                    }}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </nav>
        </header>

        {/* Scrollable settings content */}
        <main
          data-ui-region="Reading Canvas"
          data-ui-group="stream"
          className="flex-1 min-h-0 overflow-y-auto"
        >
          <section className="max-w-3xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-7 space-y-6">

            {/* ── READING & DISPLAY ──────────────────────────────────── */}
            {activeTab === 'reading' && (
              <div className="space-y-5">
                {/* Appearance & Typography */}
                <div
                  className="rounded-xl border divide-y overflow-hidden"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <div className="px-5 py-3.5" style={{ backgroundColor: 'var(--bg-chrome)' }}>
                    <h3 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                      Appearance &amp; Typography
                    </h3>
                  </div>

                  {/* Theme */}
                  <div
                    className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <div>
                      <div className="text-sm font-medium">Theme</div>
                      <div className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                        Choose light, dark, or match your operating system
                      </div>
                    </div>
                    <div
                      className="flex p-0.5 rounded-lg border self-start sm:self-auto"
                      style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
                    >
                      {(
                        [
                          { id: 'light' as ThemeMode, label: 'Light', Icon: Sun },
                          { id: 'dark' as ThemeMode, label: 'Dark', Icon: Moon },
                          { id: 'system' as ThemeMode, label: 'Auto', Icon: Monitor },
                        ]
                      ).map(({ id, label, Icon }) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => onUpdatePreferences({ theme: id })}
                          className="touch-action-btn px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                          style={{
                            backgroundColor:
                              preferences.theme === id ? 'var(--bg-canvas)' : 'transparent',
                            color:
                              preferences.theme === id ? 'var(--accent)' : 'var(--text-muted)',
                          }}
                        >
                          <Icon className="w-4 h-4" />
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Shell Theme (Presets, 3 Custom Colors, Window gradient, Light-mode Darker sidebar) */}
                  <div style={{ borderColor: 'var(--border)' }}>
                    <ShellThemePicker
                      value={preferences.shellTheme}
                      resolvedColorMode={resolvedColorMode}
                      onChange={(shellTheme) => onUpdatePreferences({ shellTheme })}
                      onToast={onToast}
                    />
                  </div>

                  {/* Typeface */}
                  <div
                    className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <div>
                      <div className="text-sm font-medium">Reading typeface</div>
                      <div className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                        Font family used inside article reading views
                      </div>
                    </div>
                    <div
                      className="flex p-0.5 rounded-lg border self-start sm:self-auto"
                      style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
                    >
                      {(['sans', 'serif'] as FontFamily[]).map((f) => (
                        <button
                          key={f}
                          type="button"
                          onClick={() => onUpdatePreferences({ fontFamily: f })}
                          className="touch-action-btn px-3.5 py-1.5 rounded-md text-xs font-medium capitalize cursor-pointer"
                          style={{
                            backgroundColor:
                              preferences.fontFamily === f ? 'var(--bg-canvas)' : 'transparent',
                            color:
                              preferences.fontFamily === f ? 'var(--accent)' : 'var(--text-muted)',
                          }}
                        >
                          {f}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Font size */}
                  <div
                    className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <div>
                      <div className="text-sm font-medium">Article font size</div>
                      <div className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                        <span className="hidden md:inline">
                          Resize anytime with <kbd>+</kbd>, <kbd>-</kbd>, or <kbd>0</kbd>
                        </span>
                        <span className="md:hidden">Adjust article body text size (13–22px)</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 self-start sm:self-auto">
                      <button
                        type="button"
                        aria-label="Decrease font size"
                        disabled={preferences.fontSize <= 13}
                        onClick={() =>
                          onUpdatePreferences({ fontSize: Math.max(13, preferences.fontSize - 1) })
                        }
                        className="touch-icon-btn p-2 sm:p-1.5 rounded-md border hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-40"
                        style={{
                          backgroundColor: 'var(--bg-canvas)',
                          borderColor: 'var(--border-strong)',
                        }}
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <span className="text-xs font-mono font-medium w-11 text-center tabular-nums">
                        {preferences.fontSize}px
                      </span>
                      <button
                        type="button"
                        aria-label="Increase font size"
                        disabled={preferences.fontSize >= 22}
                        onClick={() =>
                          onUpdatePreferences({ fontSize: Math.min(22, preferences.fontSize + 1) })
                        }
                        className="touch-icon-btn p-2 sm:p-1.5 rounded-md border hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-40"
                        style={{
                          backgroundColor: 'var(--bg-canvas)',
                          borderColor: 'var(--border-strong)',
                        }}
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                      {preferences.fontSize !== 16 && (
                        <button
                          type="button"
                          onClick={() => onUpdatePreferences({ fontSize: 16 })}
                          className="text-xs px-2 py-1 rounded hover:bg-[var(--bg-hover)] cursor-pointer"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          Reset
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Layout & Reading Behavior */}
                <div
                  className="rounded-xl border divide-y overflow-hidden"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <div className="px-5 py-3.5" style={{ backgroundColor: 'var(--bg-chrome)' }}>
                    <h3 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                      Layout &amp; Reading Behavior
                    </h3>
                  </div>

                  {/* Default layout */}
                  <div
                    className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <div>
                      <div className="text-sm font-medium">Default view layout</div>
                      <div className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                        Individual feeds and folders can also remember their own layout
                      </div>
                    </div>
                    <select
                      aria-label="Default view layout"
                      value={preferences.defaultView}
                      onChange={(e) =>
                        onUpdatePreferences({ defaultView: e.target.value as ViewMode })
                      }
                      className="px-3 py-2 text-xs rounded-lg border outline-none self-start sm:self-auto"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      {(Object.keys(VIEW_LABELS) as ViewMode[]).map((mode) => (
                        <option key={mode} value={mode}>
                          {isDesktop
                            ? `${VIEW_LABELS[mode].label} (${VIEW_LABELS[mode].key})`
                            : VIEW_LABELS[mode].label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* List density */}
                  <div
                    className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <div>
                      <div className="text-sm font-medium">List view density</div>
                      <div className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                        Row spacing in List view
                        <span className="hidden md:inline">
                          {' '}
                          (<kbd>1</kbd>)
                        </span>
                      </div>
                    </div>
                    <div
                      className="flex p-0.5 rounded-lg border self-start sm:self-auto"
                      style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
                    >
                      {(['comfort', 'compact', 'ultra'] as ListDensity[]).map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => onUpdatePreferences({ listDensity: d })}
                          className="touch-action-btn px-3 py-1.5 rounded-md text-xs font-medium capitalize cursor-pointer"
                          style={{
                            backgroundColor:
                              preferences.listDensity === d ? 'var(--bg-canvas)' : 'transparent',
                            color:
                              preferences.listDensity === d ? 'var(--accent)' : 'var(--text-muted)',
                          }}
                        >
                          {d}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Mark read on open */}
                  <label
                    className="p-5 flex items-center justify-between gap-4 cursor-pointer"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <div>
                      <div className="text-sm font-medium">Mark read when opened</div>
                      <div className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                        Automatically mark articles read when opened
                        <span className="hidden md:inline">
                          {' '}
                          or navigating with <kbd>j</kbd>/<kbd>k</kbd>
                        </span>
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={preferences.markReadOnOpen}
                      onChange={(e) => onUpdatePreferences({ markReadOnOpen: e.target.checked })}
                      className="w-4 h-4 cursor-pointer shrink-0 accent-[var(--accent)]"
                    />
                  </label>

                  {/* Mark read on scroll */}
                  <label
                    className="p-5 flex items-center justify-between gap-4 cursor-pointer"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <div>
                      <div className="text-sm font-medium">Mark read on scroll</div>
                      <div className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                        Automatically mark articles read as you scroll past them
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={preferences.markReadOnScroll}
                      onChange={(e) => onUpdatePreferences({ markReadOnScroll: e.target.checked })}
                      className="w-4 h-4 cursor-pointer shrink-0 accent-[var(--accent)]"
                    />
                  </label>
                </div>
              </div>
            )}

            {/* ── FEEDS, FOLDERS & TAGS ──────────────────────────────── */}
            {activeTab === 'feeds' && (
              <LibrarySettingsPanel
                sidebar={sidebar}
                onSidebarUpdated={onSidebarUpdated}
                onOpenAddFeed={onOpenAddFeed}
                onToast={onToast}
              />
            )}

            {/* ── NEWSLETTERS (EMAIL-TO-RSS INBOX) ───────────────────── */}
            {activeTab === 'newsletters' && (
              <NewsletterSettingsPanel
                user={user}
                isDemoMode={isDemoMode}
                folders={sidebar.folders}
                onSidebarUpdated={onSidebarUpdated}
                onOpenFeed={(feedId) => {
                  if (onOpenFeed) {
                    onOpenFeed(feedId);
                  } else {
                    onBackToReader();
                  }
                }}
                onOpenPricing={onOpenPricing}
                onToast={onToast}
              />
            )}

            {/* ── ACCOUNT & SECURITY ─────────────────────────────────── */}
            {activeTab === 'account' && (
              <div className="space-y-5">
                {isDemoMode && (
                  <div
                    className="rounded-xl border px-4 py-3 text-xs"
                    style={{
                      backgroundColor: 'var(--accent-subtle)',
                      borderColor: 'var(--accent)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    You are exploring the interactive demo. Create a free account to edit your
                    display name, email address, and password.
                  </div>
                )}

                {/* Profile form */}
                <form
                  onSubmit={(e) => void handleSaveProfile(e)}
                  className="rounded-xl border overflow-hidden"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <div className="px-5 py-3.5 border-b" style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}>
                    <h3 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                      Profile
                    </h3>
                  </div>

                  <div className="p-5 space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label htmlFor="settings-username" className="block text-xs font-medium">
                          Display name
                        </label>
                        <input
                          id="settings-username"
                          type="text"
                          value={usernameInput}
                          disabled={isDemoMode || profileSaving}
                          onChange={(e) => {
                            setUsernameInput(e.target.value);
                            setProfileError(null);
                            setProfileSuccess(null);
                          }}
                          minLength={2}
                          maxLength={40}
                          required
                          autoComplete="name"
                          className="w-full px-3 py-2 text-sm rounded-lg border outline-none focus:border-[var(--accent)] disabled:opacity-60"
                          style={{
                            backgroundColor: 'var(--bg-canvas)',
                            borderColor: 'var(--border-strong)',
                            color: 'var(--text-primary)',
                          }}
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label htmlFor="settings-email" className="block text-xs font-medium">
                          Email address
                        </label>
                        <input
                          id="settings-email"
                          type="email"
                          value={emailInput}
                          disabled={isDemoMode || profileSaving}
                          onChange={(e) => {
                            setEmailInput(e.target.value);
                            setProfileError(null);
                            setProfileSuccess(null);
                          }}
                          required
                          autoComplete="email"
                          className="w-full px-3 py-2 text-sm rounded-lg border outline-none focus:border-[var(--accent)] disabled:opacity-60"
                          style={{
                            backgroundColor: 'var(--bg-canvas)',
                            borderColor: 'var(--border-strong)',
                            color: 'var(--text-primary)',
                          }}
                        />
                      </div>
                    </div>

                    {emailChanged && !isDemoMode && (
                      <div
                        className="p-3.5 rounded-lg border space-y-2"
                        style={{
                          backgroundColor: 'var(--bg-chrome)',
                          borderColor: 'var(--border)',
                        }}
                      >
                        <label
                          htmlFor="settings-email-confirm-password"
                          className="block text-xs font-medium"
                        >
                          Confirm current password to change email
                        </label>
                        <input
                          id="settings-email-confirm-password"
                          type="password"
                          value={emailConfirmPassword}
                          disabled={profileSaving}
                          onChange={(e) => setEmailConfirmPassword(e.target.value)}
                          placeholder="Enter your current password"
                          autoComplete="current-password"
                          className="w-full sm:max-w-sm px-3 py-2 text-sm rounded-lg border outline-none focus:border-[var(--accent)]"
                          style={{
                            backgroundColor: 'var(--bg-canvas)',
                            borderColor: 'var(--border-strong)',
                            color: 'var(--text-primary)',
                          }}
                        />
                      </div>
                    )}

                    {profileError && (
                      <div className="text-xs font-medium" style={{ color: 'var(--danger)' }}>
                        {profileError}
                      </div>
                    )}
                    {profileSuccess && (
                      <div className="text-xs font-medium" style={{ color: 'var(--accent)' }}>
                        {profileSuccess}
                      </div>
                    )}

                    <div className="flex items-center justify-end pt-1">
                      <button
                        type="submit"
                        disabled={isDemoMode || !profileDirty || profileSaving}
                        className="touch-action-btn px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
                        style={{
                          backgroundColor: 'var(--accent)',
                          color: '#ffffff',
                        }}
                      >
                        {profileSaving ? 'Saving…' : 'Save profile'}
                      </button>
                    </div>
                  </div>
                </form>

                {/* Public Profile (@handle) form */}
                <form
                  onSubmit={(e) => void handleSavePublicProfile(e)}
                  className="rounded-xl border overflow-hidden"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <div
                    className="px-5 py-3.5 border-b flex items-center justify-between gap-2"
                    style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
                  >
                    <div className="flex items-center gap-2">
                      <AtSign className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
                      <h3
                        className="text-xs font-semibold uppercase tracking-wider"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        Public Profile
                      </h3>
                    </div>
                    {user.handle && (
                      <button
                        type="button"
                        onClick={() => onOpenPublicProfile(user.handle!)}
                        className="text-xs font-medium inline-flex items-center gap-1 hover:underline cursor-pointer"
                        style={{ color: 'var(--accent)' }}
                      >
                        <span>/u/{user.handle}</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="p-5 space-y-4">
                    <div className="space-y-1.5">
                      <label htmlFor="settings-handle" className="block text-xs font-medium">
                        @handle
                      </label>
                      <div className="flex items-center gap-2">
                        <div
                          className="flex items-center flex-1 sm:max-w-sm rounded-lg border overflow-hidden focus-within:border-[var(--accent)]"
                          style={{
                            backgroundColor: 'var(--bg-canvas)',
                            borderColor: 'var(--border-strong)',
                          }}
                        >
                          <span
                            className="px-2.5 py-2 text-xs font-mono border-r select-none"
                            style={{
                              backgroundColor: 'var(--bg-chrome)',
                              borderColor: 'var(--border)',
                              color: 'var(--text-muted)',
                            }}
                          >
                            /u/
                          </span>
                          <input
                            id="settings-handle"
                            type="text"
                            value={handleInput}
                            disabled={isDemoMode || publicProfileSaving}
                            onChange={(e) => {
                              setHandleInput(e.target.value);
                              setPublicProfileError(null);
                              setPublicProfileSuccess(null);
                            }}
                            placeholder="yourname"
                            maxLength={24}
                            autoComplete="username"
                            className="flex-1 min-w-0 px-3 py-2 text-sm font-mono bg-transparent outline-none disabled:opacity-60"
                            style={{ color: 'var(--text-primary)' }}
                          />
                        </div>
                      </div>
                      <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        3–24 lowercase letters, numbers, hyphens, or underscores. Leave blank to
                        remove your profile URL.
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label htmlFor="settings-bio" className="block text-xs font-medium">
                          Short bio
                        </label>
                        <span
                          className="text-[11px] tabular-nums"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {bioInput.length} / 240
                        </span>
                      </div>
                      <textarea
                        id="settings-bio"
                        rows={2}
                        maxLength={240}
                        value={bioInput}
                        disabled={isDemoMode || publicProfileSaving}
                        onChange={(e) => {
                          setBioInput(e.target.value);
                          setPublicProfileError(null);
                          setPublicProfileSuccess(null);
                        }}
                        placeholder="Tell readers what you like to follow..."
                        className="w-full px-3 py-2 text-sm rounded-lg border outline-none focus:border-[var(--accent)] resize-none disabled:opacity-60"
                        style={{
                          backgroundColor: 'var(--bg-canvas)',
                          borderColor: 'var(--border-strong)',
                          color: 'var(--text-primary)',
                        }}
                      />
                    </div>

                    {/* Privacy & opt-in checkboxes */}
                    <div
                      className="rounded-lg border divide-y overflow-hidden"
                      style={{
                        backgroundColor: 'var(--bg-chrome)',
                        borderColor: 'var(--border)',
                      }}
                    >
                      <label className="px-4 py-3 flex items-center justify-between gap-3 cursor-pointer">
                        <div>
                          <div className="text-xs font-semibold">Make profile public</div>
                          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            Anyone with your /u/{normalizedHandleInput || 'handle'} link can view
                            your name, @handle, and bio
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={profilePublic}
                          disabled={isDemoMode || publicProfileSaving}
                          onChange={(e) => {
                            setProfilePublic(e.target.checked);
                            setPublicProfileError(null);
                            setPublicProfileSuccess(null);
                          }}
                          className="w-4 h-4 cursor-pointer shrink-0 accent-[var(--accent)]"
                        />
                      </label>

                      <label
                        className={`px-4 py-3 flex items-center justify-between gap-3 ${
                          profilePublic ? 'cursor-pointer' : 'opacity-50'
                        }`}
                        style={{ borderColor: 'var(--border)' }}
                      >
                        <div>
                          <div className="text-xs font-medium">Show my blogroll</div>
                          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            Share your subscribed feeds so visitors can discover and follow them
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={profileShowBlogroll}
                          disabled={isDemoMode || publicProfileSaving || !profilePublic}
                          onChange={(e) => {
                            setProfileShowBlogroll(e.target.checked);
                            setPublicProfileError(null);
                            setPublicProfileSuccess(null);
                          }}
                          className="w-4 h-4 cursor-pointer shrink-0 accent-[var(--accent)]"
                        />
                      </label>

                      <label
                        className={`px-4 py-3 flex items-center justify-between gap-3 ${
                          profilePublic ? 'cursor-pointer' : 'opacity-50'
                        }`}
                        style={{ borderColor: 'var(--border)' }}
                      >
                        <div>
                          <div className="text-xs font-medium">Show my starred articles</div>
                          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            Display your recent starred articles as public reading picks
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={profileShowStarred}
                          disabled={isDemoMode || publicProfileSaving || !profilePublic}
                          onChange={(e) => {
                            setProfileShowStarred(e.target.checked);
                            setPublicProfileError(null);
                            setPublicProfileSuccess(null);
                          }}
                          className="w-4 h-4 cursor-pointer shrink-0 accent-[var(--accent)]"
                        />
                      </label>

                      <label
                        className={`px-4 py-3 flex items-center justify-between gap-3 ${
                          profilePublic ? 'cursor-pointer' : 'opacity-50'
                        }`}
                        style={{ borderColor: 'var(--border)' }}
                      >
                        <div>
                          <div className="text-xs font-medium">Show reading stats</div>
                          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            Display your join date and total subscribed feed count
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={profileShowStats}
                          disabled={isDemoMode || publicProfileSaving || !profilePublic}
                          onChange={(e) => {
                            setProfileShowStats(e.target.checked);
                            setPublicProfileError(null);
                            setPublicProfileSuccess(null);
                          }}
                          className="w-4 h-4 cursor-pointer shrink-0 accent-[var(--accent)]"
                        />
                      </label>
                    </div>

                    {publicProfileError && (
                      <div className="text-xs font-medium" style={{ color: 'var(--danger)' }}>
                        {publicProfileError}
                      </div>
                    )}
                    {publicProfileSuccess && (
                      <div className="text-xs font-medium" style={{ color: 'var(--accent)' }}>
                        {publicProfileSuccess}
                      </div>
                    )}

                    <div className="flex items-center justify-end pt-1">
                      <button
                        type="submit"
                        disabled={isDemoMode || !publicProfileDirty || publicProfileSaving}
                        className="touch-action-btn px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
                        style={{
                          backgroundColor: 'var(--accent)',
                          color: '#ffffff',
                        }}
                      >
                        {publicProfileSaving ? 'Saving…' : 'Save public profile'}
                      </button>
                    </div>
                  </div>
                </form>

                {/* Change password form */}
                <form
                  onSubmit={(e) => void handleChangePassword(e)}
                  className="rounded-xl border overflow-hidden"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <div
                    className="px-5 py-3.5 border-b flex items-center gap-2"
                    style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
                  >
                    <Lock className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
                    <h3 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                      Change Password
                    </h3>
                  </div>

                  <div className="p-5 space-y-4">
                    <div className="space-y-1.5">
                      <label htmlFor="settings-current-password" className="block text-xs font-medium">
                        Current password
                      </label>
                      <input
                        id="settings-current-password"
                        type="password"
                        value={currentPassword}
                        disabled={isDemoMode || passwordSaving}
                        onChange={(e) => {
                          setCurrentPassword(e.target.value);
                          setPasswordError(null);
                          setPasswordSuccess(null);
                        }}
                        autoComplete="current-password"
                        className="w-full sm:max-w-sm px-3 py-2 text-sm rounded-lg border outline-none focus:border-[var(--accent)] disabled:opacity-60"
                        style={{
                          backgroundColor: 'var(--bg-canvas)',
                          borderColor: 'var(--border-strong)',
                          color: 'var(--text-primary)',
                        }}
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label htmlFor="settings-new-password" className="block text-xs font-medium">
                          New password
                        </label>
                        <input
                          id="settings-new-password"
                          type="password"
                          value={newPassword}
                          disabled={isDemoMode || passwordSaving}
                          onChange={(e) => {
                            setNewPassword(e.target.value);
                            setPasswordError(null);
                            setPasswordSuccess(null);
                          }}
                          minLength={8}
                          placeholder="At least 8 characters"
                          autoComplete="new-password"
                          className="w-full px-3 py-2 text-sm rounded-lg border outline-none focus:border-[var(--accent)] disabled:opacity-60"
                          style={{
                            backgroundColor: 'var(--bg-canvas)',
                            borderColor: 'var(--border-strong)',
                            color: 'var(--text-primary)',
                          }}
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="settings-confirm-new-password"
                          className="block text-xs font-medium"
                        >
                          Confirm new password
                        </label>
                        <input
                          id="settings-confirm-new-password"
                          type="password"
                          value={confirmNewPassword}
                          disabled={isDemoMode || passwordSaving}
                          onChange={(e) => {
                            setConfirmNewPassword(e.target.value);
                            setPasswordError(null);
                            setPasswordSuccess(null);
                          }}
                          minLength={8}
                          placeholder="Re-enter new password"
                          autoComplete="new-password"
                          className="w-full px-3 py-2 text-sm rounded-lg border outline-none focus:border-[var(--accent)] disabled:opacity-60"
                          style={{
                            backgroundColor: 'var(--bg-canvas)',
                            borderColor: 'var(--border-strong)',
                            color: 'var(--text-primary)',
                          }}
                        />
                      </div>
                    </div>

                    {passwordError && (
                      <div className="text-xs font-medium" style={{ color: 'var(--danger)' }}>
                        {passwordError}
                      </div>
                    )}
                    {passwordSuccess && (
                      <div className="text-xs font-medium" style={{ color: 'var(--accent)' }}>
                        {passwordSuccess}
                      </div>
                    )}

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                      <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                        Updating your password signs out other active devices.
                      </span>
                      <button
                        type="submit"
                        disabled={
                          isDemoMode ||
                          passwordSaving ||
                          !currentPassword ||
                          !newPassword ||
                          !confirmNewPassword
                        }
                        className="touch-action-btn px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50 self-start sm:self-auto"
                        style={{
                          backgroundColor: 'var(--accent)',
                          color: '#ffffff',
                        }}
                      >
                        {passwordSaving ? 'Updating…' : 'Update password'}
                      </button>
                    </div>
                  </div>
                </form>

                {/* Danger Zone — Delete Account */}
                <div
                  className="rounded-xl border overflow-hidden"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'color-mix(in srgb, var(--danger) 35%, var(--border))',
                  }}
                >
                  <div
                    className="px-5 py-3.5 border-b flex flex-wrap items-center justify-between gap-3"
                    style={{
                      backgroundColor: 'rgba(220, 38, 38, 0.04)',
                      borderColor: 'var(--border)',
                    }}
                  >
                    <div className="flex items-center gap-2">
                      <Trash2 className="w-4 h-4" style={{ color: 'var(--danger)' }} />
                      <div>
                        <h3 className="text-sm font-semibold" style={{ color: 'var(--danger)' }}>
                          Delete account
                        </h3>
                        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                          Permanently remove your account, subscriptions, folders, tags, rules, and reading history.
                        </p>
                      </div>
                    </div>
                    {!deleteExpanded && (
                      <button
                        type="button"
                        disabled={isDemoMode}
                        onClick={() => {
                          setDeleteExpanded(true);
                          setDeleteError(null);
                        }}
                        className="touch-action-btn px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer disabled:opacity-50"
                        style={{
                          borderColor: 'var(--danger)',
                          color: 'var(--danger)',
                          backgroundColor: 'var(--bg-canvas)',
                        }}
                      >
                        Delete account…
                      </button>
                    )}
                  </div>

                  {deleteExpanded && (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        setDeleteError(null);
                        if (deleteConfirmText.trim() !== 'DELETE') {
                          setDeleteError('Type DELETE in all caps to confirm.');
                          return;
                        }
                        if (!deletePassword) {
                          setDeleteError('Enter your current password to confirm.');
                          return;
                        }
                        setDeleteBusy(true);
                        try {
                          await api.deleteAccount(deletePassword, deleteConfirmText.trim());
                          onAccountDeleted();
                        } catch (err) {
                          setDeleteError(err instanceof Error ? err.message : 'Unable to delete account.');
                        } finally {
                          setDeleteBusy(false);
                        }
                      }}
                      className="p-5 space-y-4"
                    >
                      <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        This action is permanent and cannot be undone. Want to keep a copy of your feeds first?{' '}
                        <button
                          type="button"
                          onClick={() => selectTab('data')}
                          className="font-medium underline underline-offset-2 cursor-pointer"
                          style={{ color: 'var(--accent)' }}
                        >
                          Export your OPML in Data &amp; Import
                        </button>
                        .
                      </p>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <label htmlFor="settings-delete-confirm" className="block text-xs font-medium">
                            Type <span className="font-mono font-semibold">DELETE</span> to confirm
                          </label>
                          <input
                            id="settings-delete-confirm"
                            type="text"
                            value={deleteConfirmText}
                            disabled={deleteBusy}
                            onChange={(e) => {
                              setDeleteConfirmText(e.target.value);
                              setDeleteError(null);
                            }}
                            placeholder="DELETE"
                            autoComplete="off"
                            className="w-full px-3 py-2 text-sm rounded-lg border outline-none font-mono"
                            style={{
                              backgroundColor: 'var(--bg-canvas)',
                              borderColor: 'var(--border-strong)',
                              color: 'var(--text-primary)',
                            }}
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label htmlFor="settings-delete-password" className="block text-xs font-medium">
                            Current password
                          </label>
                          <input
                            id="settings-delete-password"
                            type="password"
                            value={deletePassword}
                            disabled={deleteBusy}
                            onChange={(e) => {
                              setDeletePassword(e.target.value);
                              setDeleteError(null);
                            }}
                            placeholder="Enter your password"
                            autoComplete="current-password"
                            className="w-full px-3 py-2 text-sm rounded-lg border outline-none"
                            style={{
                              backgroundColor: 'var(--bg-canvas)',
                              borderColor: 'var(--border-strong)',
                              color: 'var(--text-primary)',
                            }}
                          />
                        </div>
                      </div>

                      {deleteError && (
                        <div className="text-xs font-medium" style={{ color: 'var(--danger)' }}>
                          {deleteError}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          disabled={deleteBusy}
                          onClick={() => {
                            setDeleteExpanded(false);
                            setDeletePassword('');
                            setDeleteConfirmText('');
                            setDeleteError(null);
                          }}
                          className="touch-action-btn px-3.5 py-2 rounded-lg border text-xs font-medium cursor-pointer disabled:opacity-50"
                          style={{
                            borderColor: 'var(--border-strong)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={deleteBusy || deleteConfirmText.trim() !== 'DELETE' || !deletePassword}
                          className="touch-action-btn px-4 py-2 rounded-lg text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
                          style={{ backgroundColor: 'var(--danger)' }}
                        >
                          {deleteBusy ? 'Deleting…' : 'Permanently delete account'}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              </div>
            )}

            {/* ── PLAN & USAGE ───────────────────────────────────────── */}
            {activeTab === 'plan' && (
              <div className="space-y-5">
                <div
                  className="rounded-xl border overflow-hidden"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <div
                    className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b"
                    style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0"
                        style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}
                      >
                        <Sparkles className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="text-sm font-semibold flex items-center gap-2">
                          <span>{limits.name} Plan</span>
                          <span
                            className="px-2 py-0.5 rounded text-[11px] font-medium"
                            style={{
                              backgroundColor: 'var(--accent-subtle)',
                              color: 'var(--accent)',
                            }}
                          >
                            {limits.archiveWindowDays === null
                              ? 'Permanent archive'
                              : `${limits.archiveWindowDays}-day archive`}
                          </span>
                        </div>
                        <div className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                          {user.email}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={onOpenPricing}
                      className="touch-action-btn px-3.5 py-2 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--bg-hover)] cursor-pointer self-start sm:self-auto shrink-0"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <span>{user.plan === 'pro' ? 'View plans' : 'Upgrade plan'}</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {usage && (
                    <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-4">
                      {renderUsageMeter('Feeds', usage.feeds, limits.maxFeeds)}
                      {renderUsageMeter('Folders', usage.folders, limits.maxFolders)}
                      {renderUsageMeter('Tags', usage.tags, limits.maxTags)}
                      {renderUsageMeter('Rules', usage.rules, limits.maxRules)}
                      {renderUsageMeter(
                        'Full-text extractions today',
                        usage.extractionsToday,
                        limits.maxExtractionsPerDay
                      )}
                    </div>
                  )}

                  {devPlanSwitchEnabled && (
                    <div
                      className="px-5 py-3.5 border-t flex flex-wrap items-center justify-between gap-3"
                      style={{
                        backgroundColor: 'var(--bg-chrome)',
                        borderColor: 'var(--border)',
                      }}
                    >
                      <span
                        className="text-xs font-medium"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        Test tier (local dev)
                      </span>
                      <div
                        className="flex p-0.5 rounded-lg border"
                        style={{
                          backgroundColor: 'var(--bg-canvas)',
                          borderColor: 'var(--border)',
                        }}
                      >
                        {(['free', 'plus', 'pro'] as PlanTier[]).map((tier) => (
                          <button
                            key={tier}
                            type="button"
                            disabled={switchingPlan}
                            onClick={() => void handleDevPlanChange(tier)}
                            className="px-3 py-1 rounded-md text-xs font-medium capitalize cursor-pointer disabled:opacity-60"
                            style={{
                              backgroundColor:
                                user.plan === tier ? 'var(--accent-subtle)' : 'transparent',
                              color: user.plan === tier ? 'var(--accent)' : 'var(--text-muted)',
                            }}
                          >
                            {tier}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ── OFFLINE & SYNC ─────────────────────────────────────── */}
            {activeTab === 'sync' && (
              <div className="space-y-5">
                {/* Offline Reading & Sync */}
                <div
                  className="rounded-xl border overflow-hidden"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <div
                    className="p-5 flex items-start justify-between gap-3 border-b"
                    style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
                  >
                    <div className="flex items-start gap-2.5">
                      <WifiOff
                        className="w-4 h-4 mt-0.5 shrink-0"
                        style={{ color: 'var(--accent)' }}
                      />
                      <div>
                        <div className="text-sm font-semibold flex items-center gap-2">
                          <span>Offline reading &amp; sync</span>
                          {limits.allowOfflineReading && (
                            <span
                              className="px-1.5 py-0.5 rounded text-[10px] font-semibold"
                              style={{
                                backgroundColor: 'var(--accent-subtle)',
                                color: 'var(--accent)',
                              }}
                            >
                              Enabled
                            </span>
                          )}
                        </div>
                        <div className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                          Auto-caches recent unread, Starred &amp; Read Later articles and syncs
                          changes on reconnect
                        </div>
                      </div>
                    </div>
                    {!limits.allowOfflineReading && (
                      <button
                        type="button"
                        onClick={onOpenPricing}
                        className="px-2.5 py-1.5 rounded-md border text-xs font-medium inline-flex items-center gap-1 hover:bg-[var(--bg-hover)] cursor-pointer shrink-0"
                        style={{
                          backgroundColor: 'var(--bg-canvas)',
                          borderColor: 'var(--border-strong)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        <span>Upgrade</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="p-5">
                    {limits.allowOfflineReading ? (
                      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div className="space-y-0.5" style={{ color: 'var(--text-secondary)' }}>
                          <div className="tabular-nums font-medium text-sm">
                            {offlineCachedCount.toLocaleString()} articles cached
                            {offlinePendingCount > 0 && (
                              <span className="ml-1.5" style={{ color: 'var(--accent)' }}>
                                · {offlinePendingCount} pending sync
                              </span>
                            )}
                          </div>
                          <div style={{ color: 'var(--text-muted)' }}>
                            {offlineLastSyncedAt
                              ? `Last synced ${formatRelativeTime(offlineLastSyncedAt)}`
                              : 'Not synced yet'}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={syncingOffline}
                            onClick={onSyncOffline}
                            className="touch-action-btn px-3 py-1.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-50"
                            style={{
                              backgroundColor: 'var(--bg-canvas)',
                              borderColor: 'var(--border-strong)',
                              color: 'var(--text-primary)',
                            }}
                          >
                            <RefreshCw
                              className={`w-3.5 h-3.5 ${syncingOffline ? 'animate-spin' : ''}`}
                            />
                            <span>{syncingOffline ? 'Syncing…' : 'Sync now'}</span>
                          </button>
                          {offlineCachedCount > 0 && (
                            <button
                              type="button"
                              onClick={() => void onClearOfflineCache()}
                              className="touch-icon-btn p-2 rounded-lg border hover:bg-[var(--bg-hover)] cursor-pointer"
                              style={{
                                backgroundColor: 'var(--bg-canvas)',
                                borderColor: 'var(--border-strong)',
                                color: 'var(--text-muted)',
                              }}
                              title="Clear offline cache"
                              aria-label="Clear offline cache"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                        Offline reading and background sync are available on Plus and Pro plans.
                      </div>
                    )}
                  </div>
                </div>

                {/* Fever API */}
                <div
                  className="rounded-xl border overflow-hidden"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <div
                    className="p-5 flex items-start justify-between gap-3 border-b"
                    style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
                  >
                    <div className="flex items-start gap-2.5">
                      <Smartphone
                        className="w-4 h-4 mt-0.5 shrink-0"
                        style={{ color: 'var(--accent)' }}
                      />
                      <div>
                        <div className="text-sm font-semibold flex items-center gap-2">
                          <span>Third-party app sync (Google Reader &amp; Fever API)</span>
                          {fever?.allowed && fever.enabled && (
                            <span
                              className="px-1.5 py-0.5 rounded text-[10px] font-semibold"
                              style={{
                                backgroundColor: 'var(--accent-subtle)',
                                color: 'var(--accent)',
                              }}
                            >
                              Active
                            </span>
                          )}
                        </div>
                        <div className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                          Connect NetNewsWire, Reeder, Unread, FeedMe, ReadYou, or NewsFlash
                        </div>
                      </div>
                    </div>
                    {fever && !fever.allowed && (
                      <button
                        type="button"
                        onClick={onOpenPricing}
                        className="px-2.5 py-1.5 rounded-md border text-xs font-medium inline-flex items-center gap-1 hover:bg-[var(--bg-hover)] cursor-pointer shrink-0"
                        style={{
                          backgroundColor: 'var(--bg-canvas)',
                          borderColor: 'var(--border-strong)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        <span>Upgrade</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="p-5 space-y-3 text-xs">
                    {fever && !fever.allowed && (
                      <div style={{ color: 'var(--text-muted)' }}>
                        Google Reader &amp; Fever API sync are available on Plus and Pro plans.
                      </div>
                    )}

                    {fever && fever.allowed && (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-[11px] flex items-center gap-1.5" style={{ color: 'var(--text-muted)' }}>
                              <span>Google Reader API URL</span>
                              <span
                                className="px-1.5 py-0.5 rounded text-[9.5px] font-semibold"
                                style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}
                              >
                                Recommended
                              </span>
                            </div>
                            <div className="font-mono text-xs truncate">
                              {fever.greaderEndpointUrl || fever.endpointUrl.replace(/\/fever$/, '/greader')}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              void copyValue(
                                'greader',
                                fever.greaderEndpointUrl || fever.endpointUrl.replace(/\/fever$/, '/greader')
                              )
                            }
                            className="px-2.5 py-1.5 rounded-md border text-xs inline-flex items-center gap-1 hover:bg-[var(--bg-hover)] cursor-pointer shrink-0"
                            style={{
                              borderColor: 'var(--border-strong)',
                              backgroundColor: 'var(--bg-canvas)',
                            }}
                          >
                            {copiedKey === 'greader' ? (
                              <Check className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            <span>{copiedKey === 'greader' ? 'Copied' : 'Copy'}</span>
                          </button>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              Fever API URL (legacy)
                            </div>
                            <div className="font-mono text-xs truncate">{fever.endpointUrl}</div>
                          </div>
                          <button
                            type="button"
                            onClick={() => void copyValue('url', fever.endpointUrl)}
                            className="px-2.5 py-1.5 rounded-md border text-xs inline-flex items-center gap-1 hover:bg-[var(--bg-hover)] cursor-pointer shrink-0"
                            style={{
                              borderColor: 'var(--border-strong)',
                              backgroundColor: 'var(--bg-canvas)',
                            }}
                          >
                            {copiedKey === 'url' ? (
                              <Check className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            <span>{copiedKey === 'url' ? 'Copied' : 'Copy'}</span>
                          </button>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              Email / Username
                            </div>
                            <div className="font-mono text-xs truncate">{fever.email}</div>
                          </div>
                          <button
                            type="button"
                            onClick={() => void copyValue('email', fever.email)}
                            className="px-2.5 py-1.5 rounded-md border text-xs inline-flex items-center gap-1 hover:bg-[var(--bg-hover)] cursor-pointer shrink-0"
                            style={{
                              borderColor: 'var(--border-strong)',
                              backgroundColor: 'var(--bg-canvas)',
                            }}
                          >
                            {copiedKey === 'email' ? (
                              <Check className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            <span>{copiedKey === 'email' ? 'Copied' : 'Copy'}</span>
                          </button>
                        </div>

                        {generatedPassword && (
                          <div
                            className="rounded-lg border p-3 space-y-1.5"
                            style={{
                              backgroundColor: 'var(--bg-canvas)',
                              borderColor: 'var(--accent)',
                            }}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className="font-semibold text-[11px]"
                                style={{ color: 'var(--accent)' }}
                              >
                                API Password (shown once)
                              </span>
                              <button
                                type="button"
                                onClick={() => void copyValue('password', generatedPassword)}
                                className="px-2 py-0.5 rounded border text-[11px] inline-flex items-center gap-1 hover:bg-[var(--bg-hover)] cursor-pointer"
                                style={{ borderColor: 'var(--border-strong)' }}
                              >
                                {copiedKey === 'password' ? (
                                  <Check
                                    className="w-3.5 h-3.5"
                                    style={{ color: 'var(--accent)' }}
                                  />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                                <span>{copiedKey === 'password' ? 'Copied' : 'Copy'}</span>
                              </button>
                            </div>
                            <div className="font-mono text-xs break-all select-all">
                              {generatedPassword}
                            </div>
                            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              Save this in your RSS app now. You can reset it anytime if needed.
                            </div>
                          </div>
                        )}

                        {feverError && (
                          <div className="text-xs" style={{ color: 'var(--danger)' }}>
                            {feverError}
                          </div>
                        )}

                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            disabled={feverBusy}
                            onClick={() => void handleGenerateFever()}
                            className="touch-action-btn px-3 py-1.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-60"
                            style={{
                              backgroundColor: 'var(--bg-canvas)',
                              borderColor: 'var(--border-strong)',
                              color: 'var(--text-primary)',
                            }}
                          >
                            {fever.enabled ? (
                              <RefreshCw className="w-3.5 h-3.5" />
                            ) : (
                              <KeyRound className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {fever.enabled ? 'Reset API password' : 'Generate API password'}
                            </span>
                          </button>
                          {fever.enabled && (
                            <button
                              type="button"
                              disabled={feverBusy}
                              onClick={() => void handleDisableFever()}
                              className="touch-action-btn px-3 py-1.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1 hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-60"
                              style={{
                                borderColor: 'var(--border)',
                                color: 'var(--danger)',
                              }}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Disable</span>
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* ── DATA & EXPORT ──────────────────────────────────────── */}
            {activeTab === 'data' && (
              <div className="space-y-5">
                <div
                  className="rounded-xl border divide-y overflow-hidden"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <div className="px-5 py-3.5" style={{ backgroundColor: 'var(--bg-chrome)' }}>
                    <h3 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                      Subscriptions
                    </h3>
                  </div>

                  <div
                    className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <div>
                      <div className="text-sm font-medium">Export subscriptions (OPML)</div>
                      <div className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                        Download a standard OPML 2.0 XML file including your folders and feed URLs
                      </div>
                    </div>
                    <a
                      href="/api/opml/export"
                      download="wellspring-subscriptions.opml"
                      className="touch-action-btn px-3.5 py-2 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--bg-hover)] self-start sm:self-auto shrink-0"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <Download className="w-4 h-4" />
                      <span>Export OPML</span>
                    </a>
                  </div>
                </div>

                <div
                  className="rounded-xl border divide-y overflow-hidden"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <div className="px-5 py-3.5" style={{ backgroundColor: 'var(--bg-chrome)' }}>
                    <h3 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                      Session
                    </h3>
                  </div>

                  <div
                    className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <div>
                      <div className="text-sm font-medium">Sign out of this device</div>
                      <div className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                        Signed in as {user.email}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={onLogout}
                      className="touch-action-btn px-3.5 py-2 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--bg-hover)] cursor-pointer self-start sm:self-auto shrink-0"
                      style={{
                        borderColor: 'var(--border-strong)',
                        color: 'var(--danger)',
                      }}
                    >
                      <LogOut className="w-4 h-4" />
                      <span>Sign out</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>
        </main>
      </div>
    </div>
  );
};
