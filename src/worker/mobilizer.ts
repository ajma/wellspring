import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom/worker';
import { sanitizeHtml, stripHtml } from './sanitize';

const MAX_HTML_BYTES = 2_500_000;
const FETCH_TIMEOUT_MS = 12_000;

function escapeAttr(val: string): string {
  return val.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function normalizeHtmlDocument(rawHtml: string, pageUrl: string): string {
  const hasHtmlTag = /<html\b/i.test(rawHtml);
  const safeBase =
    pageUrl && /^https?:\/\//i.test(pageUrl) ? `<base href="${escapeAttr(pageUrl)}" />` : '';

  if (!hasHtmlTag) {
    return `<!doctype html><html><head>${safeBase}</head><body>${rawHtml}</body></html>`;
  }

  if (safeBase && !/<base\b/i.test(rawHtml)) {
    if (/<head\b[^>]*>/i.test(rawHtml)) {
      return rawHtml.replace(/<head\b[^>]*>/i, (match) => `${match}${safeBase}`);
    }
    return rawHtml.replace(/<html\b[^>]*>/i, (match) => `${match}<head>${safeBase}</head>`);
  }

  return rawHtml;
}

function promoteLazyImages(document: Document): void {
  const imgs = document.querySelectorAll('img');
  for (const img of imgs) {
    const currentSrc = (img.getAttribute('src') || '').trim();
    const isPlaceholder = !currentSrc || currentSrc.startsWith('data:image/');
    if (isPlaceholder) {
      const lazySrc =
        img.getAttribute('data-src') ||
        img.getAttribute('data-lazy-src') ||
        img.getAttribute('data-original') ||
        img.getAttribute('data-url');
      if (lazySrc && lazySrc.trim()) {
        img.setAttribute('src', lazySrc.trim());
      }
    }
    const lazySrcset = img.getAttribute('data-srcset');
    if (lazySrcset && !img.getAttribute('srcset')) {
      img.setAttribute('srcset', lazySrcset);
    }
  }
}

function extractFallbackDomHtml(document: Document): string {
  for (const selector of ['script', 'style', 'noscript', 'template', 'nav', 'header', 'footer', 'aside', 'form']) {
    for (const el of document.querySelectorAll(selector)) {
      el.remove();
    }
  }
  const container =
    document.querySelector('article') ||
    document.querySelector('main') ||
    document.body;
  return container ? container.innerHTML : '';
}

/**
 * Workers-native full-text article extractor ("Mobilizer" / 'W' shortcut).
 * Parses the page DOM with LinkeDOM and extracts the primary article using
 * Mozilla Readability (the same engine behind Firefox Reader View), then
 * sanitizes and resolves URLs.
 */
export function extractReadableArticle(rawHtml: string, pageUrl: string): string {
  if (!rawHtml || !rawHtml.trim()) return '';

  const html = normalizeHtmlDocument(rawHtml, pageUrl);
  const { document } = parseHTML(html);

  promoteLazyImages(document as unknown as Document);

  // Clone-free Readability pass (Readability mutates the DOM in place)
  let extractedHtml = '';
  try {
    const reader = new Readability(document as unknown as Document, {
      charThreshold: 120,
    });
    const parsed = reader.parse();
    if (parsed?.content && stripHtml(parsed.content).length >= 40) {
      extractedHtml = parsed.content;
    }
  } catch {
    // Fall back to clean DOM extraction below
  }

  if (!extractedHtml) {
    const { document: fallbackDoc } = parseHTML(html);
    promoteLazyImages(fallbackDoc as unknown as Document);
    extractedHtml = extractFallbackDomHtml(fallbackDoc as unknown as Document);
  }

  return sanitizeHtml(extractedHtml, pageUrl);
}

export async function fetchAndMobilizeUrl(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (compatible; Wellspring/1.0; +https://wellspring.app) AppleWebKit/537.36 (KHTML, like Gecko)',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  if (!res.ok) {
    throw new Error(`Failed to fetch article page (HTTP ${res.status})`);
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('html') && !contentType.includes('xml') && !contentType.includes('text')) {
    throw new Error('Target URL is not an HTML article');
  }

  const contentLength = Number(res.headers.get('content-length') || 0);
  if (contentLength > MAX_HTML_BYTES) {
    throw new Error('Article page is too large to extract');
  }

  const html = await res.text();
  if (html.length > MAX_HTML_BYTES) {
    throw new Error('Article page is too large to extract');
  }

  const extracted = extractReadableArticle(html, res.url || url);
  if (stripHtml(extracted).length < 60) {
    throw new Error('Could not extract readable article text from this page');
  }
  return extracted;
}
