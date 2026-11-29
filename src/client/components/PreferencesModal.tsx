import React from 'react';
import { Settings, Download, Sun, Moon, Monitor, X } from 'lucide-react';
import type { FontFamily, ListDensity, ThemeMode, UserPreferences, ViewMode } from '../../shared/types';
import { VIEW_LABELS } from '../../shared/shortcuts';

interface PreferencesModalProps {
  preferences: UserPreferences;
  onUpdate: (patch: Partial<UserPreferences>) => void;
  onClose: () => void;
}

export const PreferencesModal: React.FC<PreferencesModalProps> = ({
  preferences,
  onUpdate,
  onClose,
}) => {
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
            className="p-1 rounded hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-5 text-sm overflow-y-auto">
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
                  <Icon className="w-3.5 h-3.5" />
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
                  {VIEW_LABELS[mode].label} ({VIEW_LABELS[mode].key})
                </option>
              ))}
            </select>
          </div>

          {/* List density */}
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="font-medium">List view density</div>
              <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Row spacing in List view (<kbd>1</kbd>)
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
                Resize anytime with <kbd>+</kbd>, <kbd>-</kbd>, <kbd>0</kbd> ({preferences.fontSize}px)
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

          {/* Auto mark read */}
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="font-medium">Mark read when opened</div>
              <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Automatically mark articles read on open or <kbd>j</kbd>/<kbd>k</kbd>
              </div>
            </div>
            <input
              type="checkbox"
              checked={preferences.markReadOnOpen}
              onChange={(e) => onUpdate({ markReadOnOpen: e.target.checked })}
              className="w-4 h-4 cursor-pointer"
            />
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
              <Download className="w-3.5 h-3.5" />
              Export OPML
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};
