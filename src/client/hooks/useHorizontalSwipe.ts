import { useEffect, useRef, useState } from 'react';

export interface SwipeEvaluation {
  direction: 'next' | 'prev' | null;
}

export const SWIPE_DISTANCE_THRESHOLD_PX = 72;
export const SWIPE_FLICK_DISTANCE_PX = 42;
export const SWIPE_FLICK_VELOCITY_PX_MS = 0.45;
export const SWIPE_EDGE_GUARD_PX = 18;

/**
 * Pure helper determining whether a completed horizontal swipe should trigger
 * next (swipe left, dx < 0) or prev (swipe right, dx > 0).
 */
export function evaluateHorizontalSwipe(params: {
  dx: number;
  elapsedMs: number;
  hasPrev: boolean;
  hasNext: boolean;
}): SwipeEvaluation {
  const { dx, elapsedMs, hasPrev, hasNext } = params;
  const absDx = Math.abs(dx);
  const velocity = elapsedMs > 0 ? absDx / elapsedMs : 0;
  const passed =
    absDx >= SWIPE_DISTANCE_THRESHOLD_PX ||
    (absDx >= SWIPE_FLICK_DISTANCE_PX && velocity >= SWIPE_FLICK_VELOCITY_PX_MS);

  if (!passed) return { direction: null };
  if (dx < 0 && hasNext) return { direction: 'next' };
  if (dx > 0 && hasPrev) return { direction: 'prev' };
  return { direction: null };
}

function hasHorizontallyScrollableAncestor(target: EventTarget | null, stopAt: HTMLElement): boolean {
  let node = target instanceof HTMLElement ? target : null;
  while (node && node !== stopAt) {
    const style = window.getComputedStyle(node);
    const overflowX = style.overflowX;
    if (
      (overflowX === 'auto' || overflowX === 'scroll') &&
      node.scrollWidth > node.clientWidth + 4
    ) {
      return true;
    }
    node = node.parentElement;
  }
  return false;
}

interface UseHorizontalSwipeOptions {
  containerRef: React.RefObject<HTMLDivElement | null>;
  contentRef: React.RefObject<HTMLDivElement | null>;
  hasPrev: boolean;
  hasNext: boolean;
  onPrev: () => void;
  onNext: () => void;
}

export interface SwipeIndicatorState {
  direction: 'prev' | 'next' | null;
  ready: boolean;
}

export function useHorizontalSwipe({
  containerRef,
  contentRef,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
}: UseHorizontalSwipeOptions): SwipeIndicatorState {
  const [indicator, setIndicator] = useState<SwipeIndicatorState>({ direction: null, ready: false });

  const propsRef = useRef({ hasPrev, hasNext, onPrev, onNext });
  propsRef.current = { hasPrev, hasNext, onPrev, onNext };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let active = false;
    let axis: 'undecided' | 'horizontal' | 'vertical' = 'undecided';
    let startX = 0;
    let startY = 0;
    let lastDx = 0;
    let startTime = 0;
    let currentIndicatorDir: 'prev' | 'next' | null = null;
    let currentIndicatorReady = false;

    const resetTransform = (animate: boolean) => {
      const content = contentRef.current;
      if (!content) return;
      if (animate) {
        content.style.transition =
          'transform 200ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease-out';
        content.style.transform = 'translate3d(0, 0, 0)';
        content.style.opacity = '1';
        window.setTimeout(() => {
          if (contentRef.current) {
            contentRef.current.style.transition = '';
            contentRef.current.style.transform = '';
            contentRef.current.style.opacity = '';
          }
        }, 210);
      } else {
        content.style.transition = '';
        content.style.transform = '';
        content.style.opacity = '';
      }
    };

    const clearIndicator = () => {
      if (currentIndicatorDir !== null || currentIndicatorReady) {
        currentIndicatorDir = null;
        currentIndicatorReady = false;
        setIndicator({ direction: null, ready: false });
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        active = false;
        return;
      }
      const touch = e.touches[0];
      // Leave OS back-swipe edge zones untouched
      if (
        touch.clientX < SWIPE_EDGE_GUARD_PX ||
        touch.clientX > window.innerWidth - SWIPE_EDGE_GUARD_PX
      ) {
        active = false;
        return;
      }
      // Don't hijack horizontal scrolling inside code blocks or tables
      if (hasHorizontallyScrollableAncestor(e.target, container)) {
        active = false;
        return;
      }

      active = true;
      axis = 'undecided';
      startX = touch.clientX;
      startY = touch.clientY;
      lastDx = 0;
      startTime = performance.now();
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!active || e.touches.length !== 1) return;
      const touch = e.touches[0];
      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;
      const absDx = Math.abs(dx);
      const absDy = Math.abs(dy);

      if (axis === 'undecided') {
        if (absDx < 12 && absDy < 12) return;
        if (absDx > absDy * 1.25) {
          axis = 'horizontal';
        } else {
          axis = 'vertical';
          active = false;
          return;
        }
      }

      if (axis !== 'horizontal') return;

      // Prevent vertical page jitter while dragging horizontally
      if (e.cancelable) e.preventDefault();
      lastDx = dx;

      const { hasPrev: canPrev, hasNext: canNext } = propsRef.current;
      const wantsNext = dx < 0;
      const allowed = wantsNext ? canNext : canPrev;
      const nextDir: 'prev' | 'next' | null = allowed ? (wantsNext ? 'next' : 'prev') : null;
      const ready = allowed && absDx >= SWIPE_DISTANCE_THRESHOLD_PX;

      const content = contentRef.current;
      if (content) {
        const damped = allowed
          ? Math.sign(dx) * Math.min(140, absDx * 0.62)
          : Math.sign(dx) * Math.min(34, absDx * 0.2);
        const opacity = allowed ? Math.max(0.75, 1 - absDx / 520) : 1;
        content.style.transition = 'none';
        content.style.transform = `translate3d(${damped}px, 0, 0)`;
        content.style.opacity = String(opacity);
      }

      if (nextDir !== currentIndicatorDir || ready !== currentIndicatorReady) {
        currentIndicatorDir = nextDir;
        currentIndicatorReady = ready;
        setIndicator({ direction: nextDir, ready });
      }
    };

    const finishTouch = (cancelled: boolean) => {
      if (!active && axis !== 'horizontal') return;
      const wasHorizontal = axis === 'horizontal';
      const dx = lastDx;
      const elapsedMs = Math.max(1, performance.now() - startTime);

      active = false;
      axis = 'undecided';
      lastDx = 0;
      clearIndicator();

      if (!wasHorizontal) return;

      if (!cancelled) {
        const { hasPrev: canPrev, hasNext: canNext, onPrev: goPrev, onNext: goNext } =
          propsRef.current;
        const { direction } = evaluateHorizontalSwipe({
          dx,
          elapsedMs,
          hasPrev: canPrev,
          hasNext: canNext,
        });
        if (direction === 'next') {
          resetTransform(false);
          goNext();
          return;
        }
        if (direction === 'prev') {
          resetTransform(false);
          goPrev();
          return;
        }
      }

      resetTransform(true);
    };

    const onTouchEnd = () => finishTouch(false);
    const onTouchCancel = () => finishTouch(true);

    container.addEventListener('touchstart', onTouchStart, { passive: true });
    container.addEventListener('touchmove', onTouchMove, { passive: false });
    container.addEventListener('touchend', onTouchEnd, { passive: true });
    container.addEventListener('touchcancel', onTouchCancel, { passive: true });

    return () => {
      container.removeEventListener('touchstart', onTouchStart);
      container.removeEventListener('touchmove', onTouchMove);
      container.removeEventListener('touchend', onTouchEnd);
      container.removeEventListener('touchcancel', onTouchCancel);
    };
  }, [containerRef, contentRef]);

  return indicator;
}
