import React, { useCallback, useEffect, useState } from 'react';

export type RegionGroup = 'shell' | 'sidebar' | 'stream' | 'control' | 'overlay';
export type LabelAnchor = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

export interface MeasuredRegion {
  id: string;
  label: string;
  group: RegionGroup;
  anchor: LabelAnchor;
  rect: { left: number; top: number; width: number; height: number };
}

export interface PlacedLabel {
  id: string;
  left: number;
  top: number;
  width: number;
  height: number;
}

const GROUP_STYLES: Record<
  RegionGroup,
  { border: string; fill: string; badgeBg: string; badgeText: string }
> = {
  shell: {
    border: '#38bdf8',
    fill: 'rgba(56, 189, 248, 0.08)',
    badgeBg: '#0284c7',
    badgeText: '#ffffff',
  },
  sidebar: {
    border: '#a78bfa',
    fill: 'rgba(167, 139, 250, 0.10)',
    badgeBg: '#7c3aed',
    badgeText: '#ffffff',
  },
  stream: {
    border: '#34d399',
    fill: 'rgba(52, 211, 153, 0.08)',
    badgeBg: '#059669',
    badgeText: '#ffffff',
  },
  control: {
    border: '#fbbf24',
    fill: 'rgba(251, 191, 36, 0.11)',
    badgeBg: '#d97706',
    badgeText: '#ffffff',
  },
  overlay: {
    border: '#fb7185',
    fill: 'rgba(251, 113, 133, 0.10)',
    badgeBg: '#e11d48',
    badgeText: '#ffffff',
  },
};

export const REGION_DEFINITIONS: Record<string, string> = {
  'Top Bar': 'Full-width darkest top strip housing the sidebar toggle, Global Search Bar, and global utility triggers.',
  'Global Search Bar': 'Translucent search trigger in the Top Bar that opens the Command Palette and shows active search queries.',
  'Nav Rail': 'Far-left vertical bar holding the brand emblem, top-level Rail Buttons, quick add, settings, and Account Menu trigger.',
  'Workspace Frame': 'Rounded inner container nestled inside the Outer Frame holding the Sidebar and Main Area.',
  Sidebar: 'Collapsible less-darker navigation column displaying All Articles, Folders, Subscriptions, Smart Streams, and Tags.',
  'Sidebar Header': 'Top strip of the Sidebar showing the Wellspring title, Plan badge, and quick-create controls.',
  'Mobile Drawer': 'Slide-over mobile presentation of the Sidebar with full core navigation and footer actions.',
  'Stream Header': 'Top bar of the Main Area showing the active Stream title, unread count, and stream controls.',
  'Reading Canvas': 'Scrollable main surface beneath the Stream Header rendering the Dashboard or active Stream Layout.',
  'Status Banner': 'Slim banner beneath the Stream Header for Demo mode or Offline state.',
  'Filter Switcher': 'Two-segment toggle switching between Unread and All.',
  'Layout Switcher': 'Five-icon segmented control switching between List, Expanded, Column, Card, and Magazine Layouts.',
  'Mobile Controls Strip': 'Collapsible mobile strip below the Stream Header for Filter, Sort, and Layout controls.',
  'Article List': 'Scrollable list column of Article Rows in Column Layout.',
  'Reading Pane': 'Dedicated right-hand reading panel in Column Layout.',
  'Article Modal': 'Focused overlay dialog for reading an Article in full.',
  'Article Action Bar': 'Row of per-Article controls (read, star, Read Later, extract, tag, open original).',
  'Command Palette': 'Keyboard-driven Cmd/Ctrl+K dialog for searching Articles, jumping to Streams, and quick actions.',
  'Account Menu': 'Upward popover anchored to the Nav Rail avatar for Preferences, Plans, Shortcuts, Admin, and Sign out.',
  'Confirm Dialog': 'Blocking confirmation modal for high-impact batch actions.',
};

/**
 * Matches Alt+Shift+G (Option+Shift+G on macOS) across keyboard layouts via e.code.
 */
export function isGlossaryOverlayToggle(e: Pick<KeyboardEvent, 'altKey' | 'shiftKey' | 'ctrlKey' | 'metaKey' | 'code' | 'key'>): boolean {
  if (!e.altKey || !e.shiftKey || e.ctrlKey || e.metaKey) return false;
  return e.code === 'KeyG' || e.key.toLowerCase() === 'g';
}

function rectsOverlap(
  a: { left: number; top: number; width: number; height: number },
  b: { left: number; top: number; width: number; height: number },
  pad = 4
): boolean {
  return !(
    a.left + a.width + pad <= b.left ||
    b.left + b.width + pad <= a.left ||
    a.top + a.height + pad <= b.top ||
    b.top + b.height + pad <= a.top
  );
}

/**
 * Places label pills near each region's preferred corner while preventing overlapping pills
 * and clamping cleanly inside the viewport.
 */
export function computeLabelPositions(
  regions: MeasuredRegion[],
  viewport: { width: number; height: number }
): Map<string, PlacedLabel> {
  const placed: PlacedLabel[] = [];
  const result = new Map<string, PlacedLabel>();
  const margin = 6;
  const pillH = 22;

  for (const region of regions) {
    const estWidth = Math.max(64, Math.round(region.label.length * 6.8 + 18));
    const r = region.rect;

    const anchorCoords: Record<LabelAnchor, { left: number; top: number }> = {
      'top-left': { left: r.left + 6, top: r.top + 6 },
      'top-right': { left: r.left + r.width - estWidth - 6, top: r.top + 6 },
      'bottom-left': { left: r.left + 6, top: r.top + r.height - pillH - 6 },
      'bottom-right': {
        left: r.left + r.width - estWidth - 6,
        top: r.top + r.height - pillH - 6,
      },
    };

    const order: LabelAnchor[] = [
      region.anchor,
      ...(
        (['top-left', 'top-right', 'bottom-left', 'bottom-right'] as LabelAnchor[]).filter(
          (a) => a !== region.anchor
        )
      ),
    ];

    const clamp = (pos: { left: number; top: number }) => ({
      left: Math.max(margin, Math.min(viewport.width - estWidth - margin, Math.round(pos.left))),
      top: Math.max(margin, Math.min(viewport.height - pillH - margin, Math.round(pos.top))),
    });

    let chosen = clamp(anchorCoords[order[0]]);
    let foundFree = false;

    for (const anchor of order) {
      const candidate = clamp(anchorCoords[anchor]);
      const box = { ...candidate, width: estWidth, height: pillH };
      if (!placed.some((p) => rectsOverlap(box, p))) {
        chosen = candidate;
        foundFree = true;
        break;
      }
    }

    // Fallback: nudge downward/rightward from preferred corner until free
    if (!foundFree) {
      const base = clamp(anchorCoords[order[0]]);
      for (let step = 1; step <= 8; step++) {
        const down = clamp({ left: base.left, top: base.top + step * (pillH + 4) });
        if (!placed.some((p) => rectsOverlap({ ...down, width: estWidth, height: pillH }, p))) {
          chosen = down;
          foundFree = true;
          break;
        }
        const right = clamp({ left: base.left + step * 24, top: base.top });
        if (!placed.some((p) => rectsOverlap({ ...right, width: estWidth, height: pillH }, p))) {
          chosen = right;
          foundFree = true;
          break;
        }
      }
    }

    const finalLabel: PlacedLabel = {
      id: region.id,
      left: chosen.left,
      top: chosen.top,
      width: estWidth,
      height: pillH,
    };
    placed.push(finalLabel);
    result.set(region.id, finalLabel);
  }

  return result;
}

function defaultAnchorForRegion(label: string, explicit: string | null): LabelAnchor {
  if (
    explicit === 'top-left' ||
    explicit === 'top-right' ||
    explicit === 'bottom-left' ||
    explicit === 'bottom-right'
  ) {
    return explicit;
  }
  if (label === 'Workspace Frame') return 'bottom-right';
  if (label === 'Sidebar' || label === 'Mobile Drawer') return 'bottom-right';
  if (label === 'Nav Rail') return 'bottom-left';
  if (label === 'Global Search Bar') return 'top-right';
  if (label === 'Top Bar') return 'top-left';
  return 'top-left';
}

export const DevGlossaryOverlay: React.FC = () => {
  const [active, setActive] = useState(false);
  const [regions, setRegions] = useState<MeasuredRegion[]>([]);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const measure = useCallback(() => {
    const nodes = document.querySelectorAll<HTMLElement>('[data-ui-region]');
    const next: MeasuredRegion[] = [];
    const counts = new Map<string, number>();

    nodes.forEach((el) => {
      const label = el.dataset.uiRegion;
      if (!label) return;
      const r = el.getBoundingClientRect();
      if (r.width < 6 || r.height < 6) return;
      // Ignore off-screen elements
      if (
        r.right <= 0 ||
        r.bottom <= 0 ||
        r.left >= window.innerWidth ||
        r.top >= window.innerHeight
      ) {
        return;
      }
      const idx = (counts.get(label) ?? 0) + 1;
      counts.set(label, idx);
      const rawGroup = el.dataset.uiGroup as RegionGroup | undefined;
      const group: RegionGroup =
        rawGroup && rawGroup in GROUP_STYLES ? rawGroup : 'stream';
      const anchor = defaultAnchorForRegion(label, el.dataset.uiAnchor ?? null);

      next.push({
        id: `${label}#${idx}`,
        label,
        group,
        anchor,
        rect: {
          left: Math.round(r.left),
          top: Math.round(r.top),
          width: Math.round(r.width),
          height: Math.round(r.height),
        },
      });
    });

    setRegions(next);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isGlossaryOverlayToggle(e)) {
        e.preventDefault();
        e.stopPropagation();
        setActive((v) => !v);
        return;
      }
      if (active && e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setActive(false);
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [active]);

  useEffect(() => {
    if (!active) {
      setHoveredId(null);
      return;
    }

    let rafId: number | null = null;
    const scheduleMeasure = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        measure();
      });
    };

    measure();
    window.addEventListener('resize', scheduleMeasure);
    window.addEventListener('scroll', scheduleMeasure, true);
    const observer = new MutationObserver(scheduleMeasure);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'data-ui-region'],
    });

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', scheduleMeasure);
      window.removeEventListener('scroll', scheduleMeasure, true);
      observer.disconnect();
    };
  }, [active, measure]);

  if (!active) return null;

  const viewport = {
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  };
  const labelPositions = computeLabelPositions(regions, viewport);
  const hoveredRegion = hoveredId ? regions.find((r) => r.id === hoveredId) ?? null : null;
  const isMac =
    typeof navigator !== 'undefined' &&
    /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);
  const shortcutText = isMac ? '⌥⇧G' : 'Alt+Shift+G';

  return (
    <div
      data-dev-glossary-overlay="true"
      aria-label="UI Glossary Overlay"
      className="fixed inset-0 z-[100] pointer-events-none select-none"
    >
      {/* Bounding-box outlines */}
      {regions.map((region) => {
        const style = GROUP_STYLES[region.group];
        const isHovered = hoveredId === region.id;
        const dimmed = hoveredId !== null && !isHovered;
        return (
          <div
            key={`box-${region.id}`}
            style={{
              position: 'fixed',
              left: region.rect.left,
              top: region.rect.top,
              width: region.rect.width,
              height: region.rect.height,
              border: `${isHovered ? 2 : 1.5}px dashed ${style.border}`,
              backgroundColor: isHovered ? style.fill : 'transparent',
              opacity: dimmed ? 0.28 : 1,
              borderRadius: region.label === 'Workspace Frame' ? 8 : 4,
              transition: 'opacity 120ms ease-out, background-color 120ms ease-out',
            }}
          />
        );
      })}

      {/* Interactive non-overlapping label pills */}
      {regions.map((region) => {
        const style = GROUP_STYLES[region.group];
        const pos = labelPositions.get(region.id);
        if (!pos) return null;
        const isHovered = hoveredId === region.id;
        const isCopied = copiedId === region.id;
        const dimmed = hoveredId !== null && !isHovered;

        return (
          <button
            key={`pill-${region.id}`}
            type="button"
            onMouseEnter={() => setHoveredId(region.id)}
            onMouseLeave={() => setHoveredId((prev) => (prev === region.id ? null : prev))}
            onClick={() => {
              void navigator.clipboard?.writeText(region.label).catch(() => {});
              setCopiedId(region.id);
              window.setTimeout(() => {
                setCopiedId((prev) => (prev === region.id ? null : prev));
              }, 1100);
            }}
            style={{
              position: 'fixed',
              left: pos.left,
              top: pos.top,
              backgroundColor: style.badgeBg,
              color: style.badgeText,
              opacity: dimmed ? 0.45 : 1,
              boxShadow: isHovered
                ? '0 4px 14px rgba(0, 0, 0, 0.45)'
                : '0 2px 6px rgba(0, 0, 0, 0.35)',
              transform: isHovered ? 'scale(1.04)' : 'scale(1)',
            }}
            className="pointer-events-auto h-[22px] px-2 rounded-full text-[11px] font-semibold tracking-tight leading-none inline-flex items-center gap-1 cursor-pointer transition-all whitespace-nowrap"
          >
            <span>{isCopied ? `Copied "${region.label}"` : region.label}</span>
          </button>
        );
      })}

      {/* Floating dev HUD legend bar */}
      <div
        className="pointer-events-auto fixed bottom-3 left-1/2 -translate-x-1/2 max-w-[92vw] px-3.5 py-2 rounded-xl border text-xs flex flex-wrap items-center gap-x-3 gap-y-1 shadow-2xl"
        style={{
          backgroundColor: 'rgba(11, 15, 25, 0.94)',
          borderColor: 'rgba(255, 255, 255, 0.16)',
          color: '#edf2fa',
        }}
      >
        <span className="font-semibold text-white">UI Glossary Overlay</span>
        {hoveredRegion ? (
          <span className="text-[11px] truncate max-w-[520px]" style={{ color: '#cbd5e6' }}>
            <strong style={{ color: GROUP_STYLES[hoveredRegion.group].border }}>
              {hoveredRegion.label}:
            </strong>{' '}
            {REGION_DEFINITIONS[hoveredRegion.label] ?? 'UI region'}
          </span>
        ) : (
          <span className="text-[11px]" style={{ color: '#9aa7be' }}>
            Hover a pill for definition · Click to copy name · {regions.length} regions
          </span>
        )}
        <div className="flex items-center gap-2 ml-auto">
          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/10 text-slate-200">
            {shortcutText}
          </span>
          <button
            type="button"
            onClick={() => setActive(false)}
            className="px-2 py-0.5 rounded bg-white/12 hover:bg-white/20 text-[11px] font-medium cursor-pointer"
          >
            Hide (Esc)
          </button>
        </div>
      </div>
    </div>
  );
};
