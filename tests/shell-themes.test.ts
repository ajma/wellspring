import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SHELL_THEME,
  SHELL_THEME_PRESETS,
  computeShellThemeVars,
  contrastRatio,
  formatShellThemeString,
  generateRandomShellTheme,
  parseShellThemeString,
  relativeLuminance,
  sanitizeShellTheme,
  type ShellTheme,
} from '../src/shared/shell-themes';

describe('Shell theme presets & contrast invariants', () => {
  it('maintains WCAG AA (>= 4.5:1) text contrast across every built-in preset in light and dark mode', () => {
    for (const preset of SHELL_THEME_PRESETS) {
      expect(preset.windowGradient, `${preset.id} should enable windowGradient`).toBe(true);
      for (const mode of ['light', 'dark'] as const) {
        const vars = computeShellThemeVars(preset, mode);

        const railContrast = contrastRatio(vars['--shell-rail-text'], vars['--shell-frame-bg']);
        const sidebarContrast = contrastRatio(
          vars['--shell-sidebar-text-primary'],
          vars['--shell-sidebar-bg']
        );
        const selectedContrast = contrastRatio(
          vars['--shell-sidebar-selected-text'],
          vars['--shell-sidebar-selected-bg']
        );
        const notifContrast = contrastRatio(vars['--shell-notif-text'], vars['--shell-notif-bg']);
        const canvasBg = mode === 'dark' ? '#1A1D21' : '#FFFFFF';
        const canvasAccentContrast = contrastRatio(vars['--accent'], canvasBg);

        expect(railContrast, `${preset.id} (${mode}) rail contrast`).toBeGreaterThanOrEqual(4.5);
        expect(sidebarContrast, `${preset.id} (${mode}) sidebar contrast`).toBeGreaterThanOrEqual(4.5);
        expect(selectedContrast, `${preset.id} (${mode}) selected contrast`).toBeGreaterThanOrEqual(3.0);
        expect(notifContrast, `${preset.id} (${mode}) notif contrast`).toBeGreaterThanOrEqual(3.0);
        expect(
          canvasAccentContrast,
          `${preset.id} (${mode}) canvas accent contrast`
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('auto-adapts foreground contrast even for extreme custom colors', () => {
    const extremes: ShellTheme[] = [
      { ...DEFAULT_SHELL_THEME, presetId: 'custom', systemNav: '#FFFFFF', selectedItem: '#FFEE00', notifications: '#00FFCC' },
      { ...DEFAULT_SHELL_THEME, presetId: 'custom', systemNav: '#000000', selectedItem: '#111111', notifications: '#FFFFFF' },
    ];

    for (const theme of extremes) {
      const vars = computeShellThemeVars(theme, 'light');
      expect(contrastRatio(vars['--shell-rail-text'], vars['--shell-frame-bg'])).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(vars['--shell-sidebar-text-primary'], vars['--shell-sidebar-bg'])
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(vars['--shell-sidebar-selected-text'], vars['--shell-sidebar-selected-bg'])
      ).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('Window gradient & Darker sidebar toggles', () => {
  it('toggles Slack-style radial + 45deg conic window gradient on/off via windowGradient', () => {
    const offVars = computeShellThemeVars({ ...DEFAULT_SHELL_THEME, windowGradient: false }, 'light');
    expect(offVars['--shell-frame-bg-image']).toBe('none');

    const onVars = computeShellThemeVars({ ...DEFAULT_SHELL_THEME, windowGradient: true }, 'light');
    expect(onVars['--shell-frame-bg-image']).toContain('radial-gradient(circle,');
    expect(onVars['--shell-frame-bg-image']).toContain('conic-gradient(from 45deg,');
    expect(onVars['--shell-frame-bg-image']).toContain(onVars['--shell-frame-bg']);
  });

  it('switches Sidebar between translucent darker wash and soft light surface in Light mode via darkerSidebar', () => {
    const darkSidebar = computeShellThemeVars(
      { ...DEFAULT_SHELL_THEME, systemNav: '#3B5491', darkerSidebar: true },
      'light'
    );
    const lightSidebar = computeShellThemeVars(
      { ...DEFAULT_SHELL_THEME, systemNav: '#3B5491', darkerSidebar: false },
      'light'
    );

    // Darker sidebar: translucent wash lets the full-window gradient shine right through
    expect(darkSidebar['--shell-sidebar-overlay-bg']).toContain('rgba(');
    expect(relativeLuminance(darkSidebar['--shell-sidebar-bg'])).toBeGreaterThan(
      relativeLuminance(darkSidebar['--shell-frame-bg'])
    );
    expect(relativeLuminance(darkSidebar['--shell-sidebar-bg'])).toBeLessThan(0.36);
    expect(darkSidebar['--shell-sidebar-text-primary']).toBe('#F1F5FB');

    // Light sidebar: Slack's 90% translucent white wash with dark text
    expect(lightSidebar['--shell-sidebar-overlay-bg']).toBe('rgba(255, 255, 255, 0.90)');
    expect(relativeLuminance(lightSidebar['--shell-sidebar-bg'])).toBeGreaterThan(0.75);
    expect(lightSidebar['--shell-sidebar-text-primary']).toBe('#141923');
  });

  it('uses a single unified sidebar appearance in Dark mode regardless of darkerSidebar', () => {
    const darkOn = computeShellThemeVars(
      { ...DEFAULT_SHELL_THEME, systemNav: '#3B5491', darkerSidebar: true },
      'dark'
    );
    const darkOff = computeShellThemeVars(
      { ...DEFAULT_SHELL_THEME, systemNav: '#3B5491', darkerSidebar: false },
      'dark'
    );

    expect(darkOff['--shell-sidebar-bg']).toBe(darkOn['--shell-sidebar-bg']);
    expect(darkOff['--shell-sidebar-overlay-bg']).toBe(darkOn['--shell-sidebar-overlay-bg']);
    expect(darkOff['--shell-sidebar-text-primary']).toBe(darkOn['--shell-sidebar-text-primary']);
  });
});

describe('Theme import, share, randomization, and sanitization', () => {
  it('round-trips Wellspring 3-color share strings', () => {
    const str = formatShellThemeString(DEFAULT_SHELL_THEME);
    expect(str).toBe('#4C64A6,#71A3D1,#1D3F5E');
    expect(parseShellThemeString(str)).toEqual({
      systemNav: '#4C64A6',
      selectedItem: '#71A3D1',
      notifications: '#1D3F5E',
    });
  });

  it('imports Slack 4-color theme strings by dropping Presence indication (index 2)', () => {
    // From Slack: System navigation, Selected items, Presence indication, Notifications
    const parsed = parseShellThemeString('#4C64A6, #71A3D1, #14ADFF, #1D3F5E');
    expect(parsed).toEqual({
      systemNav: '#4C64A6',
      selectedItem: '#71A3D1',
      notifications: '#1D3F5E',
    });
  });

  it('rejects malformed theme strings and sanitizes untrusted preference payloads', () => {
    expect(parseShellThemeString('not-a-theme')).toBeNull();
    expect(parseShellThemeString('#111111,#222222')).toBeNull();

    const sanitized = sanitizeShellTheme({
      presetId: 'custom',
      systemNav: 'javascript:alert(1)',
      selectedItem: '#abc',
      notifications: 'nope',
      windowGradient: 'yes' as unknown as boolean,
      darkerSidebar: false,
    });
    expect(sanitized).toEqual({
      presetId: 'custom',
      systemNav: DEFAULT_SHELL_THEME.systemNav,
      selectedItem: '#AABBCC',
      notifications: DEFAULT_SHELL_THEME.notifications,
      windowGradient: DEFAULT_SHELL_THEME.windowGradient,
      darkerSidebar: false,
    });
  });

  it('generates valid custom themes via generateRandomShellTheme preserving toggles', () => {
    const current: ShellTheme = {
      ...DEFAULT_SHELL_THEME,
      windowGradient: true,
      darkerSidebar: false,
    };
    const next = generateRandomShellTheme(current, () => 0.5);
    expect(next.presetId).toBe('custom');
    expect(next.systemNav).toMatch(/^#[0-9A-F]{6}$/);
    expect(next.selectedItem).toMatch(/^#[0-9A-F]{6}$/);
    expect(next.notifications).toMatch(/^#[0-9A-F]{6}$/);
    expect(next.windowGradient).toBe(true);
    expect(next.darkerSidebar).toBe(false);
  });
});
