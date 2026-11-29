import { sanitizeHtml, stripHtml } from './sanitize';

/**
 * Workers-native full-text article extractor ("Mobilizer" / 'W' shortcut).
 * Cleans boilerplate chrome (nav, footer, sidebar, ads, comments) and selects
 * the highest-signal article container from an HTML page.
 */
export function extractReadableArticle(rawHtml: string, pageUrl: string): string {
  if (!rawHtml) return '';

  // 1. Strip non-content sections upfront
  let cleaned = rawHtml
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, '')
    .replace(/<svg[\s\S]*?<\/svg>/gi, '')
    .replace(/<template[\s\S]*?<\/template>/gi, '')
    .replace(/<nav[\s\S]*?<\/nav>/gi, '')
    .replace(/<header[\s\S]*?<\/header>/gi, '')
    .replace(/<footer[\s\S]*?<\/footer>/gi, '')
    .replace(/<aside[\s\S]*?<\/aside>/gi, '')
    .replace(/<form[\s\S]*?<\/form>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');

  // Isolate <body> if present
  const bodyMatch = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(cleaned);
  if (bodyMatch) {
    cleaned = bodyMatch[1];
  }

  // 2. Collect candidate blocks: <article>, <main>, or major content divs/sections
  const candidates: Array<{ html: string; score: number }> = [];

  const scoreBlock = (blockHtml: string, tagBonus: number): number => {
    const text = stripHtml(blockHtml);
    if (text.length < 180) return 0;
    const paragraphs = (blockHtml.match(/<p\b/gi) || []).length;
    const links = (blockHtml.match(/<a\b/gi) || []).length;
    const linkDensity = links / Math.max(1, text.length / 80);
    // Penalize link-heavy nav/index blocks
    const densityPenalty = linkDensity > 0.6 ? 0.35 : 1;
    const commas = (text.match(/,/g) || []).length;
    return (text.length + paragraphs * 120 + commas * 15 + tagBonus) * densityPenalty;
  };

  // Match <article> blocks
  for (const m of cleaned.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article>/gi)) {
    const html = m[1];
    candidates.push({ html, score: scoreBlock(html, 500) });
  }

  // Match <main> blocks
  for (const m of cleaned.matchAll(/<main\b[^>]*>([\s\S]*?)<\/main>/gi)) {
    const html = m[1];
    candidates.push({ html, score: scoreBlock(html, 350) });
  }

  // Match semantic content divs/sections by class or id hint
  const contentHintRegex =
    /<(div|section)\b[^>]*(?:class|id)\s*=\s*["'][^"']*(?:article|post-content|entry-content|story-body|markdown-body|prose|content-body|post-body|article-body|main-content)[^"']*["'][^>]*>([\s\S]*?)<\/\1>/gi;
  for (const m of cleaned.matchAll(contentHintRegex)) {
    const html = m[2];
    candidates.push({ html, score: scoreBlock(html, 300) });
  }

  let bestHtml = '';
  candidates.sort((a, b) => b.score - a.score);
  if (candidates.length > 0 && candidates[0].score > 250) {
    bestHtml = candidates[0].html;
  } else {
    // Fallback: gather all meaningful paragraphs, headings, figures, pre/code, blockquotes, and lists
    const meaningfulBlocks = cleaned.match(
      /<(h[1-4]|p|blockquote|pre|figure|ul|ol)\b[^>]*>[\s\S]*?<\/\1>/gi
    );
    if (meaningfulBlocks && meaningfulBlocks.length > 0) {
      bestHtml = meaningfulBlocks
        .filter((b) => stripHtml(b).length >= 25 || /<img\b/i.test(b) || /<pre\b/i.test(b))
        .join('\n');
    } else {
      bestHtml = cleaned;
    }
  }

  // Clean out common share/related/newsletter blocks by class/id if small
  bestHtml = bestHtml.replace(
    /<(div|section)\b[^>]*(?:class|id)\s*=\s*["'][^"']*(?:share|social|newsletter|related-posts|comments|promo|advert|ad-slot|cookie)[^"']*["'][^>]*>[\s\S]*?<\/\1>/gi,
    ''
  );

  return sanitizeHtml(bestHtml, pageUrl);
}

export async function fetchAndMobilizeUrl(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (compatible; Wellspring/1.0; +https://wellspring.app) AppleWebKit/537.36 (KHTML, like Gecko)',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
    redirect: 'follow',
  });

  if (!res.ok) {
    throw new Error(`Failed to fetch article page (HTTP ${res.status})`);
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('html') && !contentType.includes('xml') && !contentType.includes('text')) {
    throw new Error('Target URL is not an HTML article');
  }

  const html = await res.text();
  const extracted = extractReadableArticle(html, res.url || url);
  if (stripHtml(extracted).length < 60) {
    throw new Error('Could not extract readable article text from this page');
  }
  return extracted;
}
