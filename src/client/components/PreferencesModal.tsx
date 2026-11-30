import React, { useEffect, useState } from 'react';
import {
  Settings,
  Download,
  Sun,
  Moon,
  Monitor,
  X,
  Sparkles,
  ArrowUpRight,
  Smartphone,
  Copy,
  Check,
  KeyRound,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {
  getPlanLimits,
  type FontFamily,
  type ListDensity,
  type PlanTier,
  type PlanUsage,
  type ThemeMode,
  type User,
  type UserPreferences,
  type ViewMode,
} from '../../shared/types';
import { VIEW_LABELS } from '../../shared/shortcuts';
import { api } from '../api';

interface PreferencesModalProps {
  user: User;
  preferences: UserPreferences;
  devPlanSwitchEnabled: boolean;
  onUpdate: (patch: Partial<UserPreferences>) => void;
  onSwitchDevPlan: (plan: PlanTier) => Promise<void>;
  onOpenPricing: () => void;
  onClose: () => void;
}

export const PreferencesModal: React.FC<PreferencesModalProps> = ({
  user,
  preferences,
  devPlanSwitchEnabled,
  onUpdate,
  onSwitchDevPlan,
  onOpenPricing,
  onClose,
}) => {
  const [usage, setUsage] = useState<PlanUsage | null>(null);
  const [switchingPlan, setSwitchingPlan] = useState(false);
  const [fever, setFever] = useState<{
    enabled: boolean;
    allowed: boolean;
    endpointUrl: string;
    email: string;
  } | null>(null);
  const [generatedPassword, setGeneratedPassword] = useState<string | null>(null);
  const [feverBusy, setFeverBusy] = useState(false);
  const [feverError, setFeverError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<'url' | 'email' | 'password' | null>(null);
  const limits = getPlanLimits(user.plan);
  const isDesktop = typeof window === 'undefined' || window.matchMedia('(min-width: 768px)').matches;

  useEffect(() => {
    void api
      .getUsage()
      .then((res) => setUsage(res.usage))
      .catch(() => {});
    void api
      .getFeverConfig()
      .then((res) => setFever(res))
      .catch(() => {});
  }, [user.plan]);

  const copyValue = async (key: 'url' | 'email' | 'password', value: string) => {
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

  const renderMeter = (label: string, used: number, max: number | null) => {
    const over = max !== null && used >= max;
    return (
      <div className="flex items-center justify-between text-xs">
        <span style={{ color: 'var(--text-secondary)' }}>{label}</span>
        <span
          className="font-medium tabular-nums"
          style={{ color: over ? 'var(--danger)' : 'var(--text-primary)' }}
        >
          {used.toLocaleString()} / {max === null ? 'Unlimited' : max.toLocaleString()}
        </span>
      </div>
    );
  };
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[90dvh] rounded-xl border flex flex-col overflow-hidden modal-panel-enter"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-strong)',
          boxShadow: 'var(--shadow-modal)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="px-5 py-3.5 border-b flex items-center justify-between shrink-0"
          style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
        >
          <div className="flex items-center gap-2">
            <Settings className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <h2 className="text-sm font-semibold">Preferences</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="touch-icon-btn p-2 sm:p-1.5 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <X className="w-5 h-5 sm:w-4 sm:h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-5 text-sm overflow-y-auto">
          {/* Plan & Usage summary */}
          <div
            className="p-3.5 rounded-lg border space-y-3"
            style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                <div>
                  <div className="text-xs font-semibold flex items-center gap-1.5">
                    <span>{limits.name} Plan</span>
                    <span
                      className="px-1.5 py-0.5 rounded text-[10px] font-medium"
                      style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}
                    >
                      {limits.archiveWindowDays === null
                        ? 'Permanent archive'
                        : `${limits.archiveWindowDays}-day archive`}
                    </span>
                  </div>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {user.email}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenPricing();
                }}
                className="px-2.5 py-1 rounded-md border text-xs font-medium inline-flex items-center gap-1 hover:bg-[var(--bg-hover)] cursor-pointer shrink-0"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              >
                <span>{user.plan === 'pro' ? 'View plans' : 'Upgrade'}</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {usage && (
              <div
                className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5 pt-2 border-t"
                style={{ borderColor: 'var(--border)' }}
              >
                {renderMeter('Feeds', usage.feeds, limits.maxFeeds)}
                {renderMeter('Folders', usage.folders, limits.maxFolders)}
                {renderMeter('Tags', usage.tags, limits.maxTags)}
                {renderMeter('Rules', usage.rules, limits.maxRules)}
                {renderMeter('Full-text loads today', usage.mobilizationsToday, limits.maxMobilizationsPerDay)}
              </div>
            )}

            {devPlanSwitchEnabled && (
              <div
                className="pt-2.5 border-t flex items-center justify-between gap-3"
                style={{ borderColor: 'var(--border)' }}
              >
                <span className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                  Test tier (local dev)
                </span>
                <div
                  className="flex p-0.5 rounded-md border"
                  style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border)' }}
                >
                  {(['free', 'plus', 'pro'] as PlanTier[]).map((tier) => (
                    <button
                      key={tier}
                      type="button"
                      disabled={switchingPlan}
                      onClick={() => void handleDevPlanChange(tier)}
                      className="px-2.5 py-1 rounded text-[11px] font-medium capitalize cursor-pointer disabled:opacity-60"
                      style={{
                        backgroundColor: user.plan === tier ? 'var(--accent-subtle)' : 'transparent',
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

          {/* Theme */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4">
            <div>
              <div className="font-medium">Appearance</div>
              <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Choose light, dark, or match OS
              </div>
            </div>
            <div
              className="flex p-0.5 rounded-md border"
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
                  onClick={() => onUpdate({ theme: id })}
                  className="px-2.5 py-1 rounded text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                  style={{
                    backgroundColor: preferences.theme === id ? 'var(--bg-canvas)' : 'transparent',
                    color: preferences.theme === id ? 'var(--accent)' : 'var(--text-muted)',
                  }}
                >
                  <Icon className="w-4 h-4" />
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Default layout */}
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="font-medium">Default view layout</div>
              <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Feeds can also remember their own layout
              </div>
            </div>
            <select
              value={preferences.defaultView}
              onChange={(e) => onUpdate({ defaultView: e.target.value as ViewMode })}
              className="px-2.5 py-1.5 text-xs rounded-md border outline-none"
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
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="font-medium">List view density</div>
              <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Row spacing in List view
                <span className="hidden md:inline">
                  {' '}
                  (<kbd>1</kbd>)
                </span>
              </div>
            </div>
            <div
              className="flex p-0.5 rounded-md border"
              style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
            >
              {(['comfort', 'compact', 'ultra'] as ListDensity[]).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => onUpdate({ listDensity: d })}
                  className="px-2.5 py-1 rounded text-xs font-medium capitalize cursor-pointer"
                  style={{
                    backgroundColor: preferences.listDensity === d ? 'var(--bg-canvas)' : 'transparent',
                    color: preferences.listDensity === d ? 'var(--accent)' : 'var(--text-muted)',
                  }}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>

          {/* Reading font */}
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="font-medium">Reading typeface</div>
              <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                <span className="hidden md:inline">
                  Resize anytime with <kbd>+</kbd>, <kbd>-</kbd>, <kbd>0</kbd> ({preferences.fontSize}px)
                </span>
                <span className="md:hidden">Article text font ({preferences.fontSize}px)</span>
              </div>
            </div>
            <div
              className="flex p-0.5 rounded-md border"
              style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
            >
              {(['sans', 'serif'] as FontFamily[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => onUpdate({ fontFamily: f })}
                  className="px-3 py-1 rounded text-xs font-medium capitalize cursor-pointer"
                  style={{
                    backgroundColor: preferences.fontFamily === f ? 'var(--bg-canvas)' : 'transparent',
                    color: preferences.fontFamily === f ? 'var(--accent)' : 'var(--text-muted)',
                  }}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          {/* Auto mark read on open */}
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="font-medium">Mark read when opened</div>
              <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Automatically mark articles read on open
                <span className="hidden md:inline">
                  {' '}
                  or <kbd>j</kbd>/<kbd>k</kbd>
                </span>
              </div>
            </div>
            <input
              type="checkbox"
              checked={preferences.markReadOnOpen}
              onChange={(e) => onUpdate({ markReadOnOpen: e.target.checked })}
              className="w-4 h-4 cursor-pointer"
            />
          </div>

          {/* Mark read on scroll */}
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="font-medium">Mark read on scroll</div>
              <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Mark articles read automatically as you scroll past them
              </div>
            </div>
            <input
              type="checkbox"
              checked={preferences.markReadOnScroll}
              onChange={(e) => onUpdate({ markReadOnScroll: e.target.checked })}
              className="w-4 h-4 cursor-pointer"
            />
          </div>

          {/* Third-Party App Sync (Fever API) */}
          <div
            className="pt-4 border-t space-y-3"
            style={{ borderColor: 'var(--border)' }}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2">
                <Smartphone className="w-4 h-4 mt-0.5 shrink-0" style={{ color: 'var(--accent)' }} />
                <div>
                  <div className="font-medium flex items-center gap-1.5">
                    <span>Third-party app sync (Fever API)</span>
                    {fever?.allowed && fever.enabled && (
                      <span
                        className="px-1.5 py-0.5 rounded text-[10px] font-semibold"
                        style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}
                      >
                        Active
                      </span>
                    )}
                  </div>
                  <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    Connect NetNewsWire, Reeder, Unread, or FeedMe
                  </div>
                </div>
              </div>
              {fever && !fever.allowed && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenPricing();
                  }}
                  className="px-2.5 py-1 rounded-md border text-xs font-medium inline-flex items-center gap-1 hover:bg-[var(--bg-hover)] cursor-pointer shrink-0"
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

            {fever && !fever.allowed && (
              <div
                className="text-xs rounded-lg border px-3 py-2"
                style={{
                  backgroundColor: 'var(--bg-chrome)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-muted)',
                }}
              >
                Available on Plus and Pro plans.
              </div>
            )}

            {fever && fever.allowed && (
              <div
                className="rounded-lg border p-3 space-y-2.5 text-xs"
                style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Server URL
                    </div>
                    <div className="font-mono text-[11.5px] truncate">{fever.endpointUrl}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void copyValue('url', fever.endpointUrl)}
                    className="px-2 py-1 rounded border text-[11px] inline-flex items-center gap-1 hover:bg-[var(--bg-hover)] cursor-pointer shrink-0"
                    style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-canvas)' }}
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
                    <div className="font-mono text-[11.5px] truncate">{fever.email}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void copyValue('email', fever.email)}
                    className="px-2 py-1 rounded border text-[11px] inline-flex items-center gap-1 hover:bg-[var(--bg-hover)] cursor-pointer shrink-0"
                    style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-canvas)' }}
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
                    className="rounded-md border p-2.5 space-y-1.5"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--accent)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[11px]" style={{ color: 'var(--accent)' }}>
                        API Password (shown once)
                      </span>
                      <button
                        type="button"
                        onClick={() => void copyValue('password', generatedPassword)}
                        className="px-2 py-0.5 rounded border text-[11px] inline-flex items-center gap-1 hover:bg-[var(--bg-hover)] cursor-pointer"
                        style={{ borderColor: 'var(--border-strong)' }}
                      >
                        {copiedKey === 'password' ? (
                          <Check className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedKey === 'password' ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                    <div className="font-mono text-xs break-all select-all">{generatedPassword}</div>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Save this in your RSS app now. You can reset it anytime if needed.
                    </div>
                  </div>
                )}

                {feverError && (
                  <div className="text-[11px]" style={{ color: 'var(--danger)' }}>
                    {feverError}
                  </div>
                )}

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={feverBusy}
                    onClick={() => void handleGenerateFever()}
                    className="px-2.5 py-1.5 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-60"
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
                    <span>{fever.enabled ? 'Reset API password' : 'Generate API password'}</span>
                  </button>
                  {fever.enabled && (
                    <button
                      type="button"
                      disabled={feverBusy}
                      onClick={() => void handleDisableFever()}
                      className="px-2.5 py-1.5 rounded-md border text-xs font-medium inline-flex items-center gap-1 hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-60"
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
              </div>
            )}
          </div>

          {/* OPML Export */}
          <div
            className="pt-4 border-t flex items-center justify-between gap-4"
            style={{ borderColor: 'var(--border)' }}
          >
            <div>
              <div className="font-medium">Export subscriptions</div>
              <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Download standard OPML 2.0 XML with folders
              </div>
            </div>
            <a
              href="/api/opml/export"
              download="wellspring-subscriptions.opml"
              className="px-3 py-1.5 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--bg-hover)]"
              style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
            >
              <Download className="w-4 h-4" />
              Export OPML
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};
