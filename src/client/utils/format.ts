import DOMPurify from 'dompurify';

export function formatRelativeTime(timestamp: number): string {
  const diffMs = Date.now() - timestamp;
  if (diffMs < 60_000) return 'now';
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  const d = new Date(timestamp);
  const now = new Date();
  if (d.getFullYear() === now.getFullYear()) {
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatFullDate(timestamp: number): string {
  return new Date(timestamp).toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function isHttpUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  return /^https?:\/\//i.test(url.trim());
}

export function getDomain(url: string | null | undefined): string {
  if (!url || !isHttpUrl(url)) return '';
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

let purifyHooksInstalled = false;

function ensurePurifyHooks(): void {
  if (purifyHooksInstalled || typeof DOMPurify.addHook !== 'function') return;
  purifyHooksInstalled = true;
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    const tag = node.nodeName.toUpperCase();
    if (tag === 'IMG') {
      if (node.hasAttribute('srcset')) {
        node.setAttribute('sizes', '(max-width: 768px) 100vw, 720px');
      }
      if (!node.hasAttribute('loading')) {
        node.setAttribute('loading', 'lazy');
      }
      node.setAttribute('decoding', 'async');
      // Prevent oversized HTML width/height attributes from inflating layout boxes
      const w = Number(node.getAttribute('width') || 0);
      const h = Number(node.getAttribute('height') || 0);
      if (w > 720 || h > 540) {
        node.removeAttribute('width');
        node.removeAttribute('height');
      }
    } else if (tag === 'SOURCE' && node.hasAttribute('srcset')) {
      node.setAttribute('sizes', '(max-width: 768px) 100vw, 720px');
    }
  });
}

export function sanitizeForRender(html: string): string {
  if (!html) return '';
  ensurePurifyHooks();
  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form'],
    FORBID_ATTR: ['style', 'onerror', 'onload', 'onclick'],
    ADD_ATTR: ['target', 'rel', 'loading', 'decoding', 'sizes'],
  });
}

let lastOpenedUrl = '';
let lastOpenedAt = 0;

export function openUrlInNewTab(url: string, background = false): void {
  if (!isHttpUrl(url)) return;
  const now = Date.now();
  if (url === lastOpenedUrl && now - lastOpenedAt < 400) {
    return;
  }
  lastOpenedUrl = url;
  lastOpenedAt = now;

  if (background) {
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    const isMac = /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);
    const evt = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      ctrlKey: !isMac,
      metaKey: isMac,
    });
    a.dispatchEvent(evt);
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}
