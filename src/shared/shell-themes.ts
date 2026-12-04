export interface ShellTheme {
  presetId: string;
  /** Primary Outer Frame color (Top Bar + Nav Rail + base hue for Sidebar) */
  systemNav: string;
  /** Active selected item highlight color in Sidebar (and second gradient stop) */
  selectedItem: string;
  /** Unread dots, badges & notification accent color */
  notifications: string;
  /** Blend systemNav and selectedItem into a smooth gradient across Top Bar & Nav Rail */
  windowGradient: boolean;
  /** True = less-darker tinted Sidebar; False = soft light tinted Sidebar in light mode */
  darkerSidebar: boolean;
}

export interface ShellThemePreset extends ShellTheme {
  id: string;
  name: string;
}

export const DEFAULT_SHELL_THEME: ShellTheme = {
  presetId: 'twilight',
  systemNav: '#4C64A6',
  selectedItem: '#71A3D1',
  notifications: '#1D3F5E',
  windowGradient: true,
  darkerSidebar: true,
};

export const SHELL_THEME_PRESETS: ShellThemePreset[] = [
  {
    id: 'twilight',
    presetId: 'twilight',
    name: 'Twilight',
    systemNav: '#4C64A6',
    selectedItem: '#71A3D1',
    notifications: '#1D3F5E',
    windowGradient: true,
    darkerSidebar: true,
  },
  {
    id: 'obsidian',
    presetId: 'obsidian',
    name: 'Obsidian',
    systemNav: '#0B0F19',
    selectedItem: '#2563EB',
    notifications: '#60A5FA',
    windowGradient: true,
    darkerSidebar: true,
  },
  {
    id: 'aubergine',
    presetId: 'aubergine',
    name: 'Aubergine',
    systemNav: '#3F0E40',
    selectedItem: '#1164A3',
    notifications: '#CD2553',
    windowGradient: true,
    darkerSidebar: true,
  },
  {
    id: 'evergreen',
    presetId: 'evergreen',
    name: 'Evergreen',
    systemNav: '#0E4F3C',
    selectedItem: '#1E8A68',
    notifications: '#4FD1C5',
    windowGradient: true,
    darkerSidebar: true,
  },
  {
    id: 'midnight-indigo',
    presetId: 'midnight-indigo',
    name: 'Midnight Indigo',
    systemNav: '#1E1B4B',
    selectedItem: '#6366F1',
    notifications: '#F472B6',
    windowGradient: true,
    darkerSidebar: true,
  },
  {
    id: 'oceanic',
    presetId: 'oceanic',
    name: 'Oceanic',
    systemNav: '#0C3B4E',
    selectedItem: '#0284C7',
    notifications: '#38BDF8',
    windowGradient: true,
    darkerSidebar: true,
  },
  {
    id: 'espresso',
    presetId: 'espresso',
    name: 'Espresso',
    systemNav: '#281D16',
    selectedItem: '#B45309',
    notifications: '#F59E0B',
    windowGradient: true,
    darkerSidebar: true,
  },
  {
    id: 'terracotta',
    presetId: 'terracotta',
    name: 'Terracotta',
    systemNav: '#5E241C',
    selectedItem: '#C2410C',
    notifications: '#FB923C',
    windowGradient: true,
    darkerSidebar: true,
  },
  {
    id: 'plum-berry',
    presetId: 'plum-berry',
    name: 'Plum Berry',
    systemNav: '#4A154B',
    selectedItem: '#BE185D',
    notifications: '#F472B6',
    windowGradient: true,
    darkerSidebar: true,
  },
  {
    id: 'nordic-frost',
    presetId: 'nordic-frost',
    name: 'Nordic Frost',
    systemNav: '#2B3A55',
    selectedItem: '#3B82F6',
    notifications: '#E11D48',
    windowGradient: true,
    darkerSidebar: false,
  },
];

const HEX_6_RE = /^#?[0-9a-fA-F]{6}$/;
const HEX_3_RE = /^#?[0-9a-fA-F]{3}$/;

export function normalizeHex(input: unknown, fallback: string): string {
  if (typeof input !== 'string') return fallback;
  const trimmed = input.trim();
  if (HEX_6_RE.test(trimmed)) {
    return `#${trimmed.replace(/^#/, '').toUpperCase()}`;
  }
  if (HEX_3_RE.test(trimmed)) {
    const raw = trimmed.replace(/^#/, '');
    return `#${raw[0]}${raw[0]}${raw[1]}${raw[1]}${raw[2]}${raw[2]}`.toUpperCase();
  }
  return fallback;
}

export function sanitizeShellTheme(raw: unknown): ShellTheme {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_SHELL_THEME };
  }
  const obj = raw as Partial<ShellTheme>;
  const presetId =
    typeof obj.presetId === 'string' && obj.presetId.trim().length > 0
      ? obj.presetId.trim().slice(0, 40)
      : 'custom';
  return {
    presetId,
    systemNav: normalizeHex(obj.systemNav, DEFAULT_SHELL_THEME.systemNav),
    selectedItem: normalizeHex(obj.selectedItem, DEFAULT_SHELL_THEME.selectedItem),
    notifications: normalizeHex(obj.notifications, DEFAULT_SHELL_THEME.notifications),
    windowGradient:
      typeof obj.windowGradient === 'boolean'
        ? obj.windowGradient
        : DEFAULT_SHELL_THEME.windowGradient,
    darkerSidebar:
      typeof obj.darkerSidebar === 'boolean'
        ? obj.darkerSidebar
        : DEFAULT_SHELL_THEME.darkerSidebar,
  };
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = normalizeHex(hex, '#000000').slice(1);
  return {
    r: Number.parseInt(clean.slice(0, 2), 16),
    g: Number.parseInt(clean.slice(2, 4), 16),
    b: Number.parseInt(clean.slice(4, 6), 16),
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

export function mixColors(hexA: string, hexB: string, weightB: number): string {
  const t = Math.max(0, Math.min(1, weightB));
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  return rgbToHex(
    a.r + (b.r - a.r) * t,
    a.g + (b.g - a.g) * t,
    a.b + (b.b - a.b) * t
  );
}

export function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const linear = [r, g, b].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function pickReadableText(bgHex: string): '#FFFFFF' | '#111827' {
  const whiteRatio = contrastRatio('#FFFFFF', bgHex);
  const darkRatio = contrastRatio('#111827', bgHex);
  return whiteRatio >= darkRatio ? '#FFFFFF' : '#111827';
}

function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) {
    return { h: 0, s: 0, l };
  }
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) {
    h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
  } else if (max === gn) {
    h = ((bn - rn) / d + 2) * 60;
  } else {
    h = ((rn - gn) / d + 4) * 60;
  }
  return { h, s, l };
}

function hexToHsl(hex: string): { h: number; s: number; l: number } {
  const { r, g, b } = hexToRgb(hex);
  return rgbToHsl(r, g, b);
}

function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(1, s));
  const light = Math.max(0, Math.min(1, l));
  const c = (1 - Math.abs(2 * light - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = light - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) {
    r = c;
    g = x;
  } else if (hue < 120) {
    r = x;
    g = c;
  } else if (hue < 180) {
    g = c;
    b = x;
  } else if (hue < 240) {
    g = x;
    b = c;
  } else if (hue < 300) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }
  return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
}

/**
 * Formats a compact shareable 3-color string (System navigation, Selected items, Notifications).
 */
export function formatShellThemeString(theme: ShellTheme): string {
  return `${normalizeHex(theme.systemNav, DEFAULT_SHELL_THEME.systemNav)},${normalizeHex(
    theme.selectedItem,
    DEFAULT_SHELL_THEME.selectedItem
  )},${normalizeHex(theme.notifications, DEFAULT_SHELL_THEME.notifications)}`;
}

/**
 * Parses either a Wellspring 3-color string (`#A,#B,#C`) or a Slack 4-color theme string
 * (`#SystemNav,#Selected,#Presence,#Notifications`), automatically dropping Presence indication.
 */
export function parseShellThemeString(
  raw: string
): Pick<ShellTheme, 'systemNav' | 'selectedItem' | 'notifications'> | null {
  const tokens = raw
    .split(/[\s,;]+/)
    .map((t) => t.trim())
    .filter(Boolean)
    .filter((t) => HEX_6_RE.test(t) || HEX_3_RE.test(t));

  if (tokens.length === 3) {
    return {
      systemNav: normalizeHex(tokens[0], DEFAULT_SHELL_THEME.systemNav),
      selectedItem: normalizeHex(tokens[1], DEFAULT_SHELL_THEME.selectedItem),
      notifications: normalizeHex(tokens[2], DEFAULT_SHELL_THEME.notifications),
    };
  }

  if (tokens.length >= 4) {
    // Slack 4-color format: [0]=System navigation, [1]=Selected items, [2]=Presence (ignored), [3]=Notifications
    return {
      systemNav: normalizeHex(tokens[0], DEFAULT_SHELL_THEME.systemNav),
      selectedItem: normalizeHex(tokens[1], DEFAULT_SHELL_THEME.selectedItem),
      notifications: normalizeHex(tokens[3], DEFAULT_SHELL_THEME.notifications),
    };
  }

  return null;
}

/**
 * Generates a harmonious, contrast-safe random 3-color shell theme ("Surprise me").
 */
export function generateRandomShellTheme(
  current: ShellTheme,
  rng: () => number = Math.random
): ShellTheme {
  const baseHue = Math.floor(rng() * 360);
  const sat = 0.34 + rng() * 0.34;
  const light = 0.14 + rng() * 0.16;
  const systemNav = hslToHex(baseHue, sat, light);
  const selectedHue = (baseHue + 18 + Math.floor(rng() * 36)) % 360;
  const selectedItem = hslToHex(selectedHue, 0.58 + rng() * 0.25, 0.44 + rng() * 0.14);
  const notifHue = (baseHue + 140 + Math.floor(rng() * 70)) % 360;
  const notifications = hslToHex(notifHue, 0.72 + rng() * 0.2, 0.54 + rng() * 0.1);
  return {
    presetId: 'custom',
    systemNav,
    selectedItem,
    notifications,
    windowGradient: current.windowGradient,
    darkerSidebar: current.darkerSidebar,
  };
}

/**
 * Computes all CSS custom properties needed to theme the App Shell (Outer Frame + Sidebar)
 * while guaranteeing legible text contrast in both Light and Dark color modes.
 */
export function computeShellThemeVars(
  rawTheme: ShellTheme | undefined,
  colorMode: 'light' | 'dark'
): Record<string, string> {
  const theme = sanitizeShellTheme(rawTheme);
  const isObsidian =
    theme.presetId === 'obsidian' &&
    theme.systemNav === '#0B0F19' &&
    theme.selectedItem === '#2563EB';

  const effectiveDarkerSidebar = colorMode === 'dark' ? true : theme.darkerSidebar;

  // Match Slack's chromatic frame normalization:
  // When Darker sidebar (or Dark mode) is active, Slack deepens mid-tone System navigation colors
  // while boosting saturation (e.g. #4C64A6 -> #253F7F) instead of muddy gray mixing;
  // when Light sidebar is active, Slack still enriches mid-tone nav slightly (#4C64A6 -> #3E5798).
  const rawNavHsl = hexToHsl(theme.systemNav);
  const isVeryLightCustomNav = rawNavHsl.l > 0.72 && colorMode === 'light';

  let baseFrameBg: string;
  if (isObsidian) {
    baseFrameBg = colorMode === 'dark' ? '#080B12' : '#0B0F19';
  } else if (isVeryLightCustomNav) {
    baseFrameBg = theme.systemNav;
  } else if (effectiveDarkerSidebar) {
    const targetL =
      colorMode === 'dark'
        ? Math.min(rawNavHsl.l, 0.24)
        : rawNavHsl.l > 0.31
          ? Math.max(0.24, rawNavHsl.l * 0.68)
          : rawNavHsl.l;
    const targetS =
      rawNavHsl.s > 0.04
        ? Math.min(0.88, rawNavHsl.s * (rawNavHsl.l > 0.31 ? 1.42 : 1.12))
        : rawNavHsl.s;
    baseFrameBg = hslToHex(rawNavHsl.h, targetS, targetL);
  } else {
    // Light sidebar mode: subtle chromatic enrichment for mid-tones (matches Slack #4C64A6 -> #3E5798)
    const targetL = rawNavHsl.l > 0.42 ? Math.max(0.36, rawNavHsl.l * 0.88) : rawNavHsl.l;
    const targetS = rawNavHsl.s > 0.04 ? Math.min(0.85, rawNavHsl.s * 1.12) : rawNavHsl.s;
    baseFrameBg = hslToHex(rawNavHsl.h, targetS, targetL);
  }

  const frameIsDark = relativeLuminance(baseFrameBg) < 0.36;

  // Guarantee Sidebar text clears WCAG AA (>= 4.5:1) even under the 11% luminous wash
  if (effectiveDarkerSidebar && frameIsDark && !isObsidian) {
    let step = 0;
    while (contrastRatio('#F1F5FB', mixColors(baseFrameBg, '#FFFFFF', 0.11)) < 4.6 && step < 10) {
      const cur = hexToHsl(baseFrameBg);
      baseFrameBg = hslToHex(cur.h, Math.min(0.92, cur.s * 1.05), Math.max(0.06, cur.l - 0.03));
      step++;
    }
  }

  // Window gradient: matches Slack's exact radial bloom + 45deg conic sweep across the entire window.
  // Slack uses the normalized System navigation as the 25%/75%/radial primary, and a deep rich
  // shadow tone derived from Selected items' hue as the 0%/50%/100% secondary (e.g. #253F7F <-> #001F35).
  let frameBgImage = 'none';
  if (theme.windowGradient) {
    const gradPrimary = baseFrameBg;
    const primaryHsl = hexToHsl(gradPrimary);
    const selHsl = hexToHsl(theme.selectedItem);

    let gradSecondary: string;
    if (frameIsDark) {
      if (primaryHsl.l < 0.13) {
        // Ultra-dark primary (e.g. #0B0F19): lift secondary into a deep jewel glow of Selected items' hue
        const secS = selHsl.s > 0.05 ? Math.min(0.95, selHsl.s * 1.1) : primaryHsl.s;
        gradSecondary = hslToHex(selHsl.h, secS, 0.21);
      } else {
        // Mid/deep dark primary (e.g. Sapphire #253F7F): plunge secondary into deep rich shadow of Selected items' hue (#001F35)
        const secL = effectiveDarkerSidebar
          ? Math.max(0.07, Math.min(0.11, primaryHsl.l * 0.34))
          : Math.max(0.1, Math.min(0.16, primaryHsl.l * 0.38));
        const secS = selHsl.s > 0.05 ? Math.min(1, selHsl.s * 1.65) : primaryHsl.s;
        gradSecondary = hslToHex(selHsl.h, secS, secL);
      }
    } else {
      const secL = Math.max(0.76, Math.min(0.92, primaryHsl.l - 0.08));
      gradSecondary = hslToHex(selHsl.h, Math.min(0.6, selHsl.s), secL);
    }

    frameBgImage = `radial-gradient(circle, ${gradPrimary} 20%, rgba(0, 0, 0, 0) 80%), conic-gradient(from 45deg, ${gradSecondary} 0%, ${gradPrimary} 25%, ${gradSecondary} 50%, ${gradPrimary} 75%, ${gradSecondary} 100%)`;
  }

  let sidebarBg: string;
  let sidebarOverlayBg: string;
  let sidebarSurface: string;
  let sidebarIsDark: boolean;

  if (effectiveDarkerSidebar) {
    if (frameIsDark) {
      // Less-darker step up from the darkest Outer Frame:
      // Solid color for contrast math/fallback, and Slack's 11% luminous wash so the full-window gradient shines through!
      sidebarBg = isObsidian
        ? colorMode === 'dark'
          ? '#192132'
          : '#1E273B'
        : mixColors(baseFrameBg, '#FFFFFF', 0.11);
      sidebarOverlayBg = 'rgba(246, 248, 255, 0.11)';
      sidebarSurface = 'rgba(0, 0, 0, 0.22)';
      sidebarIsDark = true;
    } else {
      // User picked a very light System navigation color while darkerSidebar is ON in Light mode
      sidebarBg = mixColors(baseFrameBg, '#000000', 0.1);
      sidebarOverlayBg = 'rgba(0, 0, 0, 0.08)';
      sidebarSurface = 'rgba(0, 0, 0, 0.12)';
      sidebarIsDark = relativeLuminance(sidebarBg) < 0.36;
    }
  } else {
    // Light mode with darkerSidebar OFF: Slack's exact 90% translucent white wash over the window gradient
    sidebarBg = mixColors('#FFFFFF', baseFrameBg, 0.1);
    sidebarOverlayBg = 'rgba(255, 255, 255, 0.90)';
    sidebarSurface = 'rgba(15, 23, 42, 0.06)';
    sidebarIsDark = false;
  }

  const selectedBg = theme.selectedItem;
  const selectedText = pickReadableText(selectedBg);
  const notifBg = theme.notifications;
  const notifText = pickReadableText(notifBg);

  // Canvas accent derived from Selected items, auto-contrasted for #FFFFFF (Light) / #1A1D21 (Dark)
  const canvasBg = colorMode === 'dark' ? '#1A1D21' : '#FFFFFF';
  let canvasAccent = theme.selectedItem;
  if (contrastRatio(canvasAccent, canvasBg) < 4.5) {
    const startHsl = hexToHsl(canvasAccent);
    const dir = colorMode === 'dark' ? 1 : -1;
    let l = startHsl.l;
    let s = startHsl.s;
    for (let step = 0; step < 30; step++) {
      l = Math.max(0.08, Math.min(0.88, l + dir * 0.03));
      const candidate = hslToHex(startHsl.h, s, l);
      canvasAccent = candidate;
      if (contrastRatio(candidate, canvasBg) >= 4.5) break;
      if (l <= 0.08 || l >= 0.88) {
        s = Math.max(0, s - 0.1);
      }
    }
  }
  const accentHsl = hexToHsl(canvasAccent);
  const canvasAccentHover = hslToHex(
    accentHsl.h,
    accentHsl.s,
    colorMode === 'dark'
      ? Math.min(0.92, accentHsl.l + 0.07)
      : Math.max(0.12, accentHsl.l - 0.07)
  );
  const accentRgb = hexToRgb(canvasAccent);
  const canvasAccentSubtle = `rgba(${accentRgb.r}, ${accentRgb.g}, ${accentRgb.b}, ${
    colorMode === 'dark' ? 0.16 : 0.11
  })`;
  const canvasSelectedBg = `rgba(${accentRgb.r}, ${accentRgb.g}, ${accentRgb.b}, ${
    colorMode === 'dark' ? 0.16 : 0.10
  })`;
  const canvasActiveRowBg = mixColors(canvasBg, canvasAccent, colorMode === 'dark' ? 0.08 : 0.05);

  // Subtle accent inside sidebar (must stay legible against sidebarBg!)
  const sidebarAccent =
    contrastRatio(theme.selectedItem, sidebarBg) >= 3.2
      ? theme.selectedItem
      : sidebarIsDark
        ? mixColors(theme.selectedItem, '#FFFFFF', 0.45)
        : mixColors(theme.selectedItem, '#000000', 0.32);

  const sidebarAccentSubtle = sidebarIsDark
    ? `color-mix(in srgb, ${sidebarAccent} 22%, transparent)`
    : `color-mix(in srgb, ${sidebarAccent} 13%, transparent)`;

  return {
    // Global Reading Canvas accent tokens derived from Selected items
    '--accent': canvasAccent,
    '--accent-hover': canvasAccentHover,
    '--accent-subtle': canvasAccentSubtle,
    '--bg-selected': canvasSelectedBg,
    '--bg-active-row': canvasActiveRowBg,

    '--shell-frame-bg': baseFrameBg,
    '--shell-frame-bg-image': frameBgImage,
    '--shell-workspace-border': frameIsDark
      ? 'rgba(255, 255, 255, 0.13)'
      : 'rgba(15, 23, 42, 0.14)',

    // Outer Frame (Top Bar + Nav Rail) foregrounds
    '--shell-rail-text': frameIsDark ? '#F3F6FC' : '#111827',
    '--shell-rail-muted': frameIsDark
      ? 'rgba(255, 255, 255, 0.76)'
      : 'rgba(17, 24, 39, 0.72)',
    '--shell-rail-hover': frameIsDark
      ? 'rgba(255, 255, 255, 0.12)'
      : 'rgba(17, 24, 39, 0.08)',
    '--shell-rail-active': frameIsDark
      ? 'rgba(255, 255, 255, 0.22)'
      : 'rgba(17, 24, 39, 0.15)',
    '--shell-rail-border': frameIsDark
      ? 'rgba(255, 255, 255, 0.12)'
      : 'rgba(17, 24, 39, 0.12)',
    '--shell-search-bg': frameIsDark
      ? 'rgba(255, 255, 255, 0.15)'
      : 'rgba(17, 24, 39, 0.08)',
    '--shell-search-bg-hover': frameIsDark
      ? 'rgba(255, 255, 255, 0.21)'
      : 'rgba(17, 24, 39, 0.13)',
    '--shell-search-border': frameIsDark
      ? 'rgba(255, 255, 255, 0.14)'
      : 'rgba(17, 24, 39, 0.13)',
    '--shell-search-text': frameIsDark
      ? 'rgba(255, 255, 255, 0.88)'
      : 'rgba(17, 24, 39, 0.80)',

    // Sidebar surface & tokens
    '--shell-sidebar-bg': sidebarBg,
    '--shell-sidebar-overlay-bg': sidebarOverlayBg,
    '--shell-sidebar-surface': sidebarSurface,
    '--shell-sidebar-hover': sidebarIsDark
      ? 'rgba(255, 255, 255, 0.09)'
      : 'rgba(15, 23, 42, 0.06)',
    '--shell-sidebar-border': sidebarIsDark
      ? 'rgba(255, 255, 255, 0.10)'
      : 'rgba(15, 23, 42, 0.10)',
    '--shell-sidebar-border-strong': sidebarIsDark
      ? 'rgba(255, 255, 255, 0.18)'
      : 'rgba(15, 23, 42, 0.18)',
    '--shell-sidebar-text-primary': sidebarIsDark ? '#F1F5FB' : '#141923',
    '--shell-sidebar-text-secondary': sidebarIsDark
      ? 'rgba(255, 255, 255, 0.84)'
      : '#374151',
    '--shell-sidebar-text-muted': sidebarIsDark
      ? 'rgba(255, 255, 255, 0.66)'
      : '#5D687A',
    '--shell-sidebar-accent': sidebarAccent,
    '--shell-sidebar-accent-subtle': sidebarAccentSubtle,
    '--shell-sidebar-selected-bg': selectedBg,
    '--shell-sidebar-selected-text': selectedText,
    '--shell-sidebar-scrollbar': sidebarIsDark
      ? 'rgba(255, 255, 255, 0.18)'
      : 'rgba(15, 23, 42, 0.18)',
    '--shell-sidebar-scrollbar-hover': sidebarIsDark
      ? 'rgba(255, 255, 255, 0.30)'
      : 'rgba(15, 23, 42, 0.32)',

    // Notifications & Brand accents
    '--shell-notif-bg': notifBg,
    '--shell-notif-text': notifText,
    '--shell-brand-bg': selectedBg,
    '--shell-brand-text': selectedText,
  };
}
