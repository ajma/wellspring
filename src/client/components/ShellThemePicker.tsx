import React, { useEffect, useState } from 'react';
import { Check, Share2, Sparkles, Upload } from 'lucide-react';
import {
  SHELL_THEME_PRESETS,
  computeShellThemeVars,
  formatShellThemeString,
  generateRandomShellTheme,
  normalizeHex,
  parseShellThemeString,
  sanitizeShellTheme,
  type ShellTheme,
} from '../../shared/shell-themes';

interface ShellThemePickerProps {
  value: ShellTheme;
  resolvedColorMode: 'light' | 'dark';
  onChange: (next: ShellTheme) => void;
  onToast: (message: string) => void;
}

const COLOR_FIELDS: Array<{
  key: 'systemNav' | 'selectedItem' | 'notifications';
  label: string;
  hint: string;
}> = [
  { key: 'systemNav', label: 'System navigation', hint: 'Top Bar & Nav Rail' },
  { key: 'selectedItem', label: 'Selected items', hint: 'Active row & gradient' },
  { key: 'notifications', label: 'Notifications', hint: 'Unread dots & badges' },
];

export const ShellThemePicker: React.FC<ShellThemePickerProps> = ({
  value,
  resolvedColorMode,
  onChange,
  onToast,
}) => {
  const theme = sanitizeShellTheme(value);
  const [tab, setTab] = useState<'presets' | 'custom'>(() =>
    theme.presetId === 'custom' ? 'custom' : 'presets'
  );
  const [hexDrafts, setHexDrafts] = useState<Record<'systemNav' | 'selectedItem' | 'notifications', string>>({
    systemNav: theme.systemNav,
    selectedItem: theme.selectedItem,
    notifications: theme.notifications,
  });
  const [importOpen, setImportOpen] = useState(false);
  const [importInput, setImportInput] = useState('');
  const [importError, setImportError] = useState<string | null>(null);

  useEffect(() => {
    setHexDrafts({
      systemNav: theme.systemNav,
      selectedItem: theme.selectedItem,
      notifications: theme.notifications,
    });
  }, [theme.systemNav, theme.selectedItem, theme.notifications]);

  const updateColor = (key: 'systemNav' | 'selectedItem' | 'notifications', hex: string) => {
    const normalized = normalizeHex(hex, theme[key]);
    onChange({
      ...theme,
      presetId: 'custom',
      [key]: normalized,
    });
  };

  const handleShare = async () => {
    const str = formatShellThemeString(theme);
    try {
      await navigator.clipboard.writeText(str);
      onToast(`Copied theme colors (${str})`);
    } catch {
      onToast(`Theme colors: ${str}`);
    }
  };

  const handleImportSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseShellThemeString(importInput);
    if (!parsed) {
      setImportError('Paste 3 hex colors (or a 4-color Slack theme string).');
      return;
    }
    setImportError(null);
    setImportInput('');
    setImportOpen(false);
    onChange({
      ...theme,
      presetId: 'custom',
      ...parsed,
    });
    onToast('Imported custom shell theme');
  };

  const handleSurpriseMe = () => {
    const next = generateRandomShellTheme(theme);
    setTab('custom');
    onChange(next);
  };

  return (
    <div className="p-5 space-y-4">
      {/* Section heading + Presets / Custom tabs */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <div className="text-sm font-medium">Shell theme</div>
          <div className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
            Customize the Top Bar, Nav Rail, and Sidebar colors
          </div>
        </div>

        <div
          className="flex items-center gap-4 border-b self-start sm:self-auto"
          style={{ borderColor: 'var(--border)' }}
        >
          {(
            [
              { id: 'presets' as const, label: 'Wellspring themes' },
              { id: 'custom' as const, label: 'Custom theme' },
            ]
          ).map(({ id, label }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className="pb-2 text-xs font-medium cursor-pointer transition-colors relative -mb-px"
                style={{
                  color: active ? 'var(--accent)' : 'var(--text-muted)',
                  borderBottom: active ? '2px solid var(--accent)' : '2px solid transparent',
                }}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Presets Grid */}
      {tab === 'presets' && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          {SHELL_THEME_PRESETS.map((preset) => {
            const isSelected =
              theme.presetId === preset.id &&
              theme.systemNav === preset.systemNav &&
              theme.selectedItem === preset.selectedItem &&
              theme.notifications === preset.notifications;
            const previewVars = computeShellThemeVars(preset, resolvedColorMode);

            return (
              <button
                key={preset.id}
                type="button"
                onClick={() =>
                  onChange({
                    presetId: preset.id,
                    systemNav: preset.systemNav,
                    selectedItem: preset.selectedItem,
                    notifications: preset.notifications,
                    windowGradient: preset.windowGradient,
                    darkerSidebar: preset.darkerSidebar,
                  })
                }
                className="group text-left rounded-lg border p-2 transition-all cursor-pointer hover:border-[var(--accent)]"
                style={{
                  backgroundColor: isSelected ? 'var(--accent-subtle)' : 'var(--bg-canvas)',
                  borderColor: isSelected ? 'var(--accent)' : 'var(--border)',
                }}
              >
                {/* Miniature App Shell Preview */}
                <div
                  className="h-12 rounded-[5px] overflow-hidden flex flex-col border"
                  style={{
                    backgroundColor: previewVars['--shell-frame-bg'],
                    backgroundImage: previewVars['--shell-frame-bg-image'],
                    borderColor: 'rgba(128, 128, 128, 0.22)',
                  }}
                >
                  {/* Mini Top Bar */}
                  <div className="h-2.5 flex items-center justify-center px-1.5 shrink-0">
                    <div
                      className="w-8 h-1 rounded-full"
                      style={{ backgroundColor: previewVars['--shell-search-bg'] }}
                    />
                  </div>
                  {/* Mini Body: Rail + Workspace Frame */}
                  <div className="flex-1 flex min-h-0 pr-[2px] pb-[2px]">
                    {/* Mini Nav Rail */}
                    <div className="w-2.5 shrink-0 flex flex-col items-center pt-1 gap-1">
                      <span
                        className="w-1.5 h-1.5 rounded-[2px]"
                        style={{ backgroundColor: previewVars['--shell-brand-bg'] }}
                      />
                      <span
                        className="w-1.5 h-1.5 rounded-full"
                        style={{ backgroundColor: previewVars['--shell-notif-bg'] }}
                      />
                    </div>
                    {/* Mini Workspace Frame */}
                    <div className="flex-1 flex rounded-[3px] overflow-hidden">
                      {/* Mini Sidebar (translucent over gradient when darkerSidebar is ON) */}
                      <div
                        className="w-[42%] p-1 flex flex-col gap-1"
                        style={{ backgroundColor: previewVars['--shell-sidebar-overlay-bg'] }}
                      >
                        <div
                          className="h-1.5 w-full rounded-[2px]"
                          style={{ backgroundColor: previewVars['--shell-sidebar-selected-bg'] }}
                        />
                        <div
                          className="h-1 w-3/4 rounded-full opacity-45"
                          style={{ backgroundColor: previewVars['--shell-sidebar-text-primary'] }}
                        />
                        <div
                          className="h-1 w-1/2 rounded-full opacity-35"
                          style={{ backgroundColor: previewVars['--shell-sidebar-text-primary'] }}
                        />
                      </div>
                      {/* Mini Canvas */}
                      <div
                        className="flex-1"
                        style={{
                          backgroundColor: resolvedColorMode === 'dark' ? '#1A1D21' : '#FFFFFF',
                        }}
                      />
                    </div>
                  </div>
                </div>

                <div className="mt-1.5 flex items-center justify-between gap-1">
                  <span
                    className="text-[11px] font-medium truncate"
                    style={{ color: isSelected ? 'var(--accent)' : 'var(--text-primary)' }}
                  >
                    {preset.name}
                  </span>
                  {isSelected && (
                    <Check className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Custom Theme Controls */}
      {tab === 'custom' && (
        <div className="space-y-3.5">
          {/* Quick actions: Share / Import / Surprise me */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleShare()}
              className="touch-action-btn px-2.5 py-1.5 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--bg-hover)] cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Share</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setImportOpen((v) => !v);
                setImportError(null);
              }}
              className="touch-action-btn px-2.5 py-1.5 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--bg-hover)] cursor-pointer"
              style={{
                backgroundColor: importOpen ? 'var(--accent-subtle)' : 'var(--bg-canvas)',
                borderColor: importOpen ? 'var(--accent)' : 'var(--border-strong)',
                color: importOpen ? 'var(--accent)' : 'var(--text-primary)',
              }}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import</span>
            </button>

            <button
              type="button"
              onClick={handleSurpriseMe}
              className="touch-action-btn px-2.5 py-1.5 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--bg-hover)] cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
              <span>Surprise me</span>
            </button>
          </div>

          {importOpen && (
            <form
              onSubmit={handleImportSubmit}
              className="p-3 rounded-lg border space-y-2"
              style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
            >
              <div className="text-xs font-medium">
                Paste 3 Wellspring hex colors or a 4-color Slack theme string
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={importInput}
                  onChange={(e) => {
                    setImportInput(e.target.value);
                    setImportError(null);
                  }}
                  placeholder="#3F0E40,#1164A3,#CD2553"
                  className="flex-1 px-2.5 py-1.5 rounded-md border text-xs font-mono outline-none"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
                <button
                  type="submit"
                  className="touch-action-btn px-3 py-1.5 rounded-md text-xs font-medium text-white cursor-pointer shrink-0"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  Apply
                </button>
              </div>
              {importError && (
                <div className="text-xs" style={{ color: 'var(--danger)' }}>
                  {importError}
                </div>
              )}
            </form>
          )}

          {/* 3 Color Pickers */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {COLOR_FIELDS.map(({ key, label, hint }) => (
              <div key={key} className="space-y-1.5">
                <div>
                  <div className="text-xs font-medium">{label}</div>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {hint}
                  </div>
                </div>
                <div
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-strong)',
                  }}
                >
                  <label className="relative w-6 h-6 rounded-full shrink-0 cursor-pointer border overflow-hidden" style={{ borderColor: 'var(--border-strong)', backgroundColor: theme[key] }}>
                    <input
                      type="color"
                      aria-label={`${label} color picker`}
                      value={theme[key]}
                      onChange={(e) => updateColor(key, e.target.value)}
                      className="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
                    />
                  </label>
                  <input
                    type="text"
                    aria-label={`${label} hex value`}
                    value={hexDrafts[key]}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      setHexDrafts((prev) => ({ ...prev, [key]: nextVal }));
                      if (/^#?[0-9a-fA-F]{6}$/.test(nextVal.trim())) {
                        updateColor(key, nextVal);
                      }
                    }}
                    onBlur={() => {
                      const normalized = normalizeHex(hexDrafts[key], theme[key]);
                      setHexDrafts((prev) => ({ ...prev, [key]: normalized }));
                      if (normalized !== theme[key]) {
                        updateColor(key, normalized);
                      }
                    }}
                    maxLength={7}
                    className="flex-1 min-w-0 bg-transparent text-xs font-mono uppercase outline-none"
                    style={{ color: 'var(--text-primary)' }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Window gradient toggle + Light-mode-only Darker sidebar toggle (matches Slack) */}
      <div className="pt-3 border-t space-y-3" style={{ borderColor: 'var(--border)' }}>
        <label className="flex items-start gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={theme.windowGradient}
            onChange={(e) =>
              onChange({
                ...theme,
                windowGradient: e.target.checked,
              })
            }
            className="w-4 h-4 mt-0.5 rounded accent-[var(--accent)] cursor-pointer shrink-0"
          />
          <div className="min-w-0">
            <div className="text-sm font-medium leading-tight">Window gradient</div>
            <div className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Blend System navigation and Selected items colors together in the Top Bar, Nav Rail, and Sidebar
            </div>
          </div>
        </label>

        {resolvedColorMode === 'light' && (
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={theme.darkerSidebar}
              onChange={(e) =>
                onChange({
                  ...theme,
                  darkerSidebar: e.target.checked,
                })
              }
              className="w-4 h-4 mt-0.5 rounded accent-[var(--accent)] cursor-pointer shrink-0"
            />
            <div className="min-w-0">
              <div className="text-sm font-medium leading-tight">Darker sidebar</div>
              <div className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                Use a darker tinted Sidebar surface instead of a light Sidebar
              </div>
            </div>
          </label>
        )}
      </div>
    </div>
  );
};
