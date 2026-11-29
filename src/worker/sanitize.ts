// Lightweight, Workers-safe HTML sanitization and metadata extraction

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  hellip: '…',
  copy: '©',
};

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&([a-zA-Z]+);/g, (match, name) => NAMED_ENTITIES[name.toLowerCase()] ?? match);
}

export function stripHtml(html: string): string {
  if (!html) return '';
  const withoutBlocks = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ');
  const text = decodeHtmlEntities(withoutBlocks.replace(/<[^>]+>/g, ' '));
  return text.replace(/\s+/g, ' ').trim();
}

export function createSummary(htmlOrText: string, maxLength = 280): string {
  const plain = stripHtml(htmlOrText);
  if (plain.length <= maxLength) return plain;
  const cut = plain.slice(0, maxLength);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > maxLength * 0.6 ? cut.slice(0, lastSpace) : cut).trim() + '…';
}

export function resolveUrl(rawUrl: string | null | undefined, baseUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('javascript:') || trimmed.startsWith('mailto:')) {
    return null;
  }
  try {
    const resolved = baseUrl ? new URL(trimmed, baseUrl) : new URL(trimmed);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return null;
    return resolved.toString();
  } catch {
    return null;
  }
}

export function extractFirstImageUrl(html: string, baseUrl?: string | null): string | null {
  if (!html) return null;
  const imgRegex = /<img\b[^>]*\b(?:src|data-src)\s*=\s*["']([^"']+)["'][^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = imgRegex.exec(html)) !== null) {
    const fullTag = match[0];
    const src = match[1];
    // Skip tiny tracking pixels & spacers
    if (/(?:width|height)\s*=\s*["']?(?:1|0)(?:px)?["']?/i.test(fullTag)) continue;
    if (/pixel|spacer|beacon|feeds\.feedburner\.com\/~r|doubleclick|gravatar\.com\/avatar.*s=16/i.test(src)) continue;
    const resolved = resolveUrl(decodeHtmlEntities(src), baseUrl);
    if (resolved) return resolved;
  }
  return null;
}

export function sanitizeHtml(html: string, baseUrl?: string | null): string {
  if (!html) return '';
  let out = html
    // Remove dangerous blocks entirely
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/<object[\s\S]*?<\/object>/gi, '')
    .replace(/<embed[\s\S]*?>/gi, '')
    .replace(/<form[\s\S]*?<\/form>/gi, '')
    .replace(/<meta[^>]*>/gi, '')
    .replace(/<link[^>]*>/gi, '')
    .replace(/<base[^>]*>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');

  // Strip inline event handlers and dangerous protocols
  out = out
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s+style\s*=\s*(?:"[^"]*"|'[^']*')/gi, '')
    .replace(/(href|src)\s*=\s*["']\s*javascript:[^"']*["']/gi, '$1="#"')
    .replace(/(href|src)\s*=\s*["']\s*vbscript:[^"']*["']/gi, '$1="#"');

  // Resolve relative href/src URLs against baseUrl
  if (baseUrl) {
    out = out.replace(/\b(href|src)\s*=\s*(["'])([^"']+)\2/gi, (full, attr: string, quote: string, val: string) => {
      if (val.startsWith('#') || val.startsWith('mailto:')) return full;
      const resolved = resolveUrl(decodeHtmlEntities(val), baseUrl);
      return resolved ? `${attr}=${quote}${resolved}${quote}` : full;
    });
  }

  return out.trim();
}
