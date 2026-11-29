// Cancellable, subtle eased scroll helper that always lands at the exact target offset
// without fighting rapid j/k presses or collapsing articles.

const activeAnimations = new WeakMap<HTMLElement, number>();

export function findScrollParent(el: HTMLElement | null): HTMLElement | null {
  let curr = el?.parentElement ?? null;
  while (curr) {
    const style = window.getComputedStyle(curr);
    if (/(auto|scroll)/.test(style.overflowY)) {
      return curr;
    }
    curr = curr.parentElement;
  }
  return document.scrollingElement as HTMLElement | null;
}

export function cancelScrollAnimation(container: HTMLElement): void {
  const raf = activeAnimations.get(container);
  if (raf !== undefined) {
    window.cancelAnimationFrame(raf);
    activeAnimations.delete(container);
  }
}

export function smoothScrollToElement(
  el: HTMLElement,
  options: {
    block?: 'start' | 'nearest';
    offsetTop?: number;
    durationMs?: number;
  } = {}
): void {
  const container = findScrollParent(el);
  if (!container) return;

  const { block = 'start', offsetTop = 0, durationMs = 190 } = options;
  const containerRect = container.getBoundingClientRect();
  const elRect = el.getBoundingClientRect();

  let targetScrollTop = container.scrollTop;

  if (block === 'start') {
    targetScrollTop = container.scrollTop + (elRect.top - containerRect.top) - offsetTop;
  } else {
    // 'nearest'
    const topDiff = elRect.top - containerRect.top - offsetTop;
    const bottomDiff = elRect.bottom - containerRect.bottom + 8;
    if (topDiff < 0) {
      targetScrollTop = container.scrollTop + topDiff;
    } else if (bottomDiff > 0) {
      targetScrollTop = container.scrollTop + bottomDiff;
    } else {
      return; // already comfortably in view
    }
  }

  const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
  targetScrollTop = Math.max(0, Math.min(maxScroll, targetScrollTop));

  const startScrollTop = container.scrollTop;
  const delta = targetScrollTop - startScrollTop;
  if (Math.abs(delta) < 1) return;

  cancelScrollAnimation(container);

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reducedMotion || durationMs <= 0) {
    container.scrollTop = targetScrollTop;
    return;
  }

  // Avoid dizzy whip-scrolling when jumping out of a very long collapsed article:
  // snap close to the target first, then glide smoothly the final ~120px.
  const maxSmoothDelta = Math.max(240, container.clientHeight * 0.75);
  let effectiveStart = startScrollTop;
  if (Math.abs(delta) > maxSmoothDelta) {
    effectiveStart = targetScrollTop - Math.sign(delta) * 100;
    container.scrollTop = effectiveStart;
  }
  const effectiveDelta = targetScrollTop - effectiveStart;

  const startTime = performance.now();
  const step = (now: number) => {
    const elapsed = now - startTime;
    const t = Math.min(1, elapsed / durationMs);
    // Cubic ease-out: quick start, gentle settle
    const eased = 1 - Math.pow(1 - t, 3);
    container.scrollTop = effectiveStart + effectiveDelta * eased;
    if (t < 1) {
      activeAnimations.set(container, window.requestAnimationFrame(step));
    } else {
      container.scrollTop = targetScrollTop;
      activeAnimations.delete(container);
    }
  };

  activeAnimations.set(container, window.requestAnimationFrame(step));
}
