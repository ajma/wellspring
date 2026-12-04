import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

export interface ParsedTooltip {
  text: string;
  shortcut: string | null;
}

const KEY_TOKEN =
  '(?:(?:Ctrl|Shift|Alt|Cmd|Meta|⌘)\\s*[+ ]?\\s*)?(?:[a-zA-Z0-9?/\\[\\].,+-]|Esc|Enter|Space|Tab|↑|↓|←|→)';
const SHORTCUT_PATTERN = new RegExp(`^${KEY_TOKEN}(?:\\s+(?:or|then|/)\\s+${KEY_TOKEN})*$`);

/**
 * Splits a button's `title` string into a human-readable label and an optional
 * keyboard shortcut suffix (e.g. "List view (1)" -> { text: "List view", shortcut: "1" }).
 * Non-shortcut parentheticals like "(Pro)" or "(enabled)" stay inside `text`.
 */
export function parseTooltipContent(raw: string): ParsedTooltip {
  const trimmed = raw.trim();
  const match = trimmed.match(/^(.*?)\s+\(([^()]+)\)$/);
  if (!match) {
    return { text: trimmed, shortcut: null };
  }
  const label = match[1].trim();
  const candidate = match[2].trim();
  if (!label || !SHORTCUT_PATTERN.test(candidate)) {
    return { text: trimmed, shortcut: null };
  }
  return {
    text: label,
    shortcut: candidate.replace(/\s+or\s+/g, ' / '),
  };
}

interface TooltipState {
  target: HTMLElement;
  parsed: ParsedTooltip;
}

const HOVER_DELAY_MS = 220;
const WARM_WINDOW_MS = 350;

/**
 * Global fine-pointer tooltip overlay for all buttons/links with a `title` attribute.
 * Shows an Apple-style dark pill tooltip with formatted shortcut key badge,
 * instant warm-hover switching across adjacent icons, and viewport edge clamping.
 * Disabled on coarse/touch pointers.
 */
export const GlobalTooltip: React.FC = () => {
  const [tip, setTip] = useState<TooltipState | null>(null);
  const [coords, setCoords] = useState<{ left: number; top: number; ready: boolean }>({
    left: 0,
    top: 0,
    ready: false,
  });

  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const activeTargetRef = useRef<HTMLElement | null>(null);
  const showTimerRef = useRef<number | null>(null);
  const lastHiddenAtRef = useRef<number>(0);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');

    const clearTimer = () => {
      if (showTimerRef.current !== null) {
        window.clearTimeout(showTimerRef.current);
        showTimerRef.current = null;
      }
    };

    const restoreNativeTitle = (el: HTMLElement | null) => {
      if (!el) return;
      const saved = el.getAttribute('data-native-title');
      if (saved !== null) {
        el.setAttribute('title', saved);
        el.removeAttribute('data-native-title');
      }
    };

    const hide = (recordWarm = true) => {
      clearTimer();
      if (activeTargetRef.current) {
        restoreNativeTitle(activeTargetRef.current);
        activeTargetRef.current = null;
      }
      setTip((curr) => {
        if (curr && recordWarm) {
          lastHiddenAtRef.current = Date.now();
        }
        return null;
      });
    };

    const findTooltipTrigger = (start: EventTarget | null): HTMLElement | null => {
      if (!(start instanceof Element)) return null;
      const el = start.closest('button, a, [role="button"]');
      if (!(el instanceof HTMLElement)) return null;
      const raw = el.getAttribute('title') || el.getAttribute('data-native-title');
      if (!raw || !raw.trim()) return null;
      return el;
    };

    const onPointerOver = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || !finePointer.matches) return;
      const trigger = findTooltipTrigger(e.target);
      if (!trigger) {
        if (activeTargetRef.current) hide();
        return;
      }
      if (trigger === activeTargetRef.current) return;

      // Switching from one trigger to another
      const wasVisible = activeTargetRef.current !== null;
      clearTimer();
      restoreNativeTitle(activeTargetRef.current);
      activeTargetRef.current = trigger;

      const raw = trigger.getAttribute('title') || trigger.getAttribute('data-native-title') || '';
      if (trigger.hasAttribute('title')) {
        trigger.setAttribute('data-native-title', raw);
        trigger.removeAttribute('title');
      }

      const parsed = parseTooltipContent(raw);
      const isWarm = wasVisible || Date.now() - lastHiddenAtRef.current < WARM_WINDOW_MS;
      const delay = isWarm ? 0 : HOVER_DELAY_MS;

      if (delay === 0) {
        setTip({ target: trigger, parsed });
      } else {
        showTimerRef.current = window.setTimeout(() => {
          if (activeTargetRef.current === trigger && document.contains(trigger)) {
            setTip({ target: trigger, parsed });
          }
        }, delay);
      }
    };

    const onPointerOut = (e: PointerEvent) => {
      if (!activeTargetRef.current) return;
      const next = e.relatedTarget instanceof Node ? e.relatedTarget : null;
      if (next && activeTargetRef.current.contains(next)) return;
      hide();
    };

    const onDismiss = () => hide(false);

    document.addEventListener('pointerover', onPointerOver, true);
    document.addEventListener('pointerout', onPointerOut, true);
    document.addEventListener('pointerdown', onDismiss, true);
    document.addEventListener('keydown', onDismiss, true);
    window.addEventListener('scroll', onDismiss, true);
    window.addEventListener('blur', onDismiss);

    return () => {
      hide(false);
      document.removeEventListener('pointerover', onPointerOver, true);
      document.removeEventListener('pointerout', onPointerOut, true);
      document.removeEventListener('pointerdown', onDismiss, true);
      document.removeEventListener('keydown', onDismiss, true);
      window.removeEventListener('scroll', onDismiss, true);
      window.removeEventListener('blur', onDismiss);
    };
  }, []);

  useLayoutEffect(() => {
    if (!tip || !tooltipRef.current) {
      setCoords((prev) => (prev.ready ? { ...prev, ready: false } : prev));
      return;
    }
    const triggerRect = tip.target.getBoundingClientRect();
    const tipRect = tooltipRef.current.getBoundingClientRect();
    const margin = 8;
    const gap = 7;

    let left = triggerRect.left + triggerRect.width / 2 - tipRect.width / 2;
    left = Math.max(margin, Math.min(window.innerWidth - tipRect.width - margin, left));

    const fitsBelow = triggerRect.bottom + gap + tipRect.height + margin <= window.innerHeight;
    const top = fitsBelow
      ? triggerRect.bottom + gap
      : Math.max(margin, triggerRect.top - tipRect.height - gap);

    setCoords({ left: Math.round(left), top: Math.round(top), ready: true });
  }, [tip]);

  if (!tip) return null;

  return (
    <div
      ref={tooltipRef}
      role="tooltip"
      className="fixed z-[100] pointer-events-none select-none flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11.5px] font-medium leading-none whitespace-nowrap shadow-lg"
      style={{
        left: coords.left,
        top: coords.top,
        opacity: coords.ready ? 1 : 0,
        backgroundColor: '#181c24',
        color: '#f3f5f8',
        border: '1px solid rgba(255, 255, 255, 0.12)',
        transition: 'opacity 100ms ease-out',
      }}
    >
      <span>{tip.parsed.text}</span>
      {tip.parsed.shortcut && (
        <span
          className="inline-flex items-center px-1.5 py-0.5 rounded text-[10.5px] font-mono leading-none"
          style={{
            backgroundColor: 'rgba(255, 255, 255, 0.14)',
            color: '#ffffff',
            border: '1px solid rgba(255, 255, 255, 0.18)',
          }}
        >
          {tip.parsed.shortcut}
        </span>
      )}
    </div>
  );
};
