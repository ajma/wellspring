import { XMLParser } from 'fast-xml-parser';
import { createSummary, decodeHtmlEntities, extractFirstImageUrl, resolveUrl, sanitizeHtml } from './sanitize';

export interface ParsedArticle {
  guid: string;
  url: string;
  title: string;
  author: string | null;
  summary: string;
  contentHtml: string;
  thumbnailUrl: string | null;
  publishedAt: number;
}

export interface ParsedFeed {
  title: string;
  description: string | null;
  siteUrl: string | null;
  iconUrl: string | null;
  articles: ParsedArticle[];
}

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  cdataPropName: '__cdata',
  trimValues: true,
  parseTagValue: false,
  processEntities: true,
});

function asArray<T>(value: T | T[] | undefined | null): T[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

function extractText(node: unknown): string {
  if (node === null || node === undefined) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (typeof node === 'object') {
    const rec = node as Record<string, unknown>;
    if (typeof rec.__cdata === 'string') return rec.__cdata;
    if (typeof rec['#text'] === 'string' || typeof rec['#text'] === 'number') return String(rec['#text']);
    if (typeof rec.div === 'string') return rec.div;
  }
  return '';
}

function parseDate(value: unknown): number {
  const str = extractText(value).trim();
  if (!str) return Date.now();
  const ts = Date.parse(str);
  return Number.isFinite(ts) ? ts : Date.now();
}

function faviconFor(siteUrl: string | null, feedUrl: string): string | null {
  const target = siteUrl || feedUrl;
  try {
    const parsed = new URL(target);
    return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(parsed.hostname)}&sz=64`;
  } catch {
    return null;
  }
}

function pickAtomLink(links: unknown, rels: string[] = ['alternate', '']): string | null {
  const list = asArray(links);
  for (const rel of rels) {
    for (const item of list) {
      if (typeof item === 'string') {
        if (rel === '') return item;
        continue;
      }
      if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>;
        const itemRel = typeof rec['@_rel'] === 'string' ? rec['@_rel'] : '';
        const href = typeof rec['@_href'] === 'string' ? rec['@_href'] : '';
        if (href && (itemRel === rel || (!itemRel && rel === 'alternate'))) {
          return href;
        }
      }
    }
  }
  for (const item of list) {
    if (item && typeof item === 'object') {
      const href = (item as Record<string, unknown>)['@_href'];
      if (typeof href === 'string' && href) return href;
    }
  }
  return null;
}

function extractMediaThumbnail(item: Record<string, unknown>, baseUrl: string | null): string | null {
  const candidates: Array<string | null> = [];

  const mediaThumbs = asArray(item['media:thumbnail']);
  for (const t of mediaThumbs) {
    if (t && typeof t === 'object') {
      const u = (t as Record<string, unknown>)['@_url'];
      if (typeof u === 'string') candidates.push(u);
    }
  }

  const mediaContents = asArray(item['media:content']);
  for (const mc of mediaContents) {
    if (mc && typeof mc === 'object') {
      const rec = mc as Record<string, unknown>;
      const medium = String(rec['@_medium'] ?? '');
      const type = String(rec['@_type'] ?? '');
      const u = rec['@_url'];
      if (typeof u === 'string' && (!medium || medium === 'image' || type.startsWith('image/'))) {
        candidates.push(u);
      }
      if (rec['media:thumbnail'] && typeof rec['media:thumbnail'] === 'object') {
        const tu = (rec['media:thumbnail'] as Record<string, unknown>)['@_url'];
        if (typeof tu === 'string') candidates.push(tu);
      }
    }
  }

  const mediaGroup = item['media:group'] as Record<string, unknown> | undefined;
  if (mediaGroup && typeof mediaGroup === 'object') {
    const groupThumbs = asArray(mediaGroup['media:thumbnail']);
    for (const t of groupThumbs) {
      if (t && typeof t === 'object') {
        const u = (t as Record<string, unknown>)['@_url'];
        if (typeof u === 'string') candidates.push(u);
      }
    }
  }

  const enclosures = asArray(item.enclosure);
  for (const enc of enclosures) {
    if (enc && typeof enc === 'object') {
      const rec = enc as Record<string, unknown>;
      const type = String(rec['@_type'] ?? '');
      const u = rec['@_url'] ?? rec['@_href'];
      if (typeof u === 'string' && (type.startsWith('image/') || /\.(png|jpe?g|webp|gif)(\?|$)/i.test(u))) {
        candidates.push(u);
      }
    }
  }

  for (const c of candidates) {
    const resolved = resolveUrl(c, baseUrl);
    if (resolved) return resolved;
  }
  return null;
}

export function parseFeedContent(raw: string, feedUrl: string): ParsedFeed {
  const trimmed = raw.trim();

  // JSON Feed 1.0 / 1.1
  if (trimmed.startsWith('{')) {
    const json = JSON.parse(trimmed) as {
      title?: string;
      description?: string;
      home_page_url?: string;
      icon?: string;
      favicon?: string;
      items?: Array<{
        id?: string;
        url?: string;
        external_url?: string;
        title?: string;
        content_html?: string;
        content_text?: string;
        summary?: string;
        image?: string;
        banner_image?: string;
        date_published?: string;
        date_modified?: string;
        author?: { name?: string };
        authors?: Array<{ name?: string }>;
      }>;
    };
    const siteUrl = resolveUrl(json.home_page_url, feedUrl) ?? feedUrl;
    const articles: ParsedArticle[] = (json.items ?? []).slice(0, 100).map((item, idx) => {
      const url = resolveUrl(item.url || item.external_url, siteUrl) || feedUrl;
      const rawHtml = item.content_html || (item.content_text ? `<p>${item.content_text.replace(/\n/g, '<br/>')}</p>` : '') || item.summary || '';
      const contentHtml = sanitizeHtml(rawHtml, url);
      const summary = createSummary(item.summary || item.content_text || contentHtml);
      const thumb =
        resolveUrl(item.image || item.banner_image, url) || extractFirstImageUrl(contentHtml, url);
      const author = item.authors?.[0]?.name || item.author?.name || null;
      return {
        guid: String(item.id || url || `${feedUrl}#${idx}`),
        url,
        title: decodeHtmlEntities((item.title || 'Untitled').trim()),
        author,
        summary,
        contentHtml,
        thumbnailUrl: thumb,
        publishedAt: parseDate(item.date_published || item.date_modified),
      };
    });

    return {
      title: decodeHtmlEntities((json.title || new URL(feedUrl).hostname).trim()),
      description: json.description ? decodeHtmlEntities(json.description.trim()) : null,
      siteUrl,
      iconUrl: resolveUrl(json.favicon || json.icon, siteUrl) || faviconFor(siteUrl, feedUrl),
      articles,
    };
  }

  const parsed = xmlParser.parse(trimmed) as Record<string, unknown>;

  // RSS 2.0
  if (parsed.rss && typeof parsed.rss === 'object') {
    const channel = (parsed.rss as Record<string, unknown>).channel as Record<string, unknown> | undefined;
    if (!channel) throw new Error('Invalid RSS feed: missing channel');
    const siteUrl = resolveUrl(extractText(channel.link), feedUrl);
    const channelImage = channel.image as Record<string, unknown> | undefined;
    const rawIcon = channelImage ? extractText(channelImage.url) : null;

    const items = asArray(channel.item as Record<string, unknown> | Record<string, unknown>[]);
    const articles: ParsedArticle[] = items.slice(0, 100).map((item, idx) => {
      const link = resolveUrl(extractText(item.link), siteUrl || feedUrl) || feedUrl;
      const guid = extractText(item.guid) || link || `${feedUrl}#${idx}`;
      const rawContent =
        extractText(item['content:encoded']) ||
        extractText(item.content) ||
        extractText(item.description) ||
        '';
      const contentHtml = sanitizeHtml(rawContent, link);
      const summary = createSummary(extractText(item.description) || contentHtml);
      const author =
        extractText(item['dc:creator']) ||
        extractText(item.author) ||
        extractText(item.creator) ||
        null;
      const thumb = extractMediaThumbnail(item, link) || extractFirstImageUrl(contentHtml, link);

      return {
        guid: guid.trim(),
        url: link,
        title: decodeHtmlEntities(extractText(item.title).trim() || 'Untitled'),
        author: author ? decodeHtmlEntities(author.trim()) : null,
        summary,
        contentHtml,
        thumbnailUrl: thumb,
        publishedAt: parseDate(item.pubDate || item['dc:date'] || item.published || item.updated),
      };
    });

    return {
      title: decodeHtmlEntities(extractText(channel.title).trim() || new URL(feedUrl).hostname),
      description: extractText(channel.description).trim() || null,
      siteUrl,
      iconUrl: resolveUrl(rawIcon, siteUrl || feedUrl) || faviconFor(siteUrl, feedUrl),
      articles,
    };
  }

  // Atom 1.0
  if (parsed.feed && typeof parsed.feed === 'object') {
    const feed = parsed.feed as Record<string, unknown>;
    const siteUrl = resolveUrl(pickAtomLink(feed.link, ['alternate', '']), feedUrl);
    const rawIcon = extractText(feed.icon) || extractText(feed.logo) || null;
    const entries = asArray(feed.entry as Record<string, unknown> | Record<string, unknown>[]);

    const articles: ParsedArticle[] = entries.slice(0, 100).map((entry, idx) => {
      const link = resolveUrl(pickAtomLink(entry.link, ['alternate', '']), siteUrl || feedUrl) || feedUrl;
      const guid = extractText(entry.id) || link || `${feedUrl}#${idx}`;
      const rawContent = extractText(entry.content) || extractText(entry.summary) || '';
      const contentHtml = sanitizeHtml(rawContent, link);
      const summary = createSummary(extractText(entry.summary) || contentHtml);
      const authorNode = Array.isArray(entry.author) ? entry.author[0] : entry.author;
      const author =
        authorNode && typeof authorNode === 'object'
          ? extractText((authorNode as Record<string, unknown>).name)
          : extractText(authorNode);
      const thumb = extractMediaThumbnail(entry, link) || extractFirstImageUrl(contentHtml, link);

      return {
        guid: guid.trim(),
        url: link,
        title: decodeHtmlEntities(extractText(entry.title).trim() || 'Untitled'),
        author: author ? decodeHtmlEntities(author.trim()) : null,
        summary,
        contentHtml,
        thumbnailUrl: thumb,
        publishedAt: parseDate(entry.published || entry.updated),
      };
    });

    return {
      title: decodeHtmlEntities(extractText(feed.title).trim() || new URL(feedUrl).hostname),
      description: extractText(feed.subtitle).trim() || null,
      siteUrl,
      iconUrl: resolveUrl(rawIcon, siteUrl || feedUrl) || faviconFor(siteUrl, feedUrl),
      articles,
    };
  }

  // RSS 1.0 / RDF
  const rdf = (parsed['rdf:RDF'] || parsed.RDF) as Record<string, unknown> | undefined;
  if (rdf && typeof rdf === 'object') {
    const channel = (rdf.channel || {}) as Record<string, unknown>;
    const siteUrl = resolveUrl(extractText(channel.link), feedUrl);
    const items = asArray(rdf.item as Record<string, unknown> | Record<string, unknown>[]);
    const articles: ParsedArticle[] = items.slice(0, 100).map((item, idx) => {
      const link = resolveUrl(extractText(item.link), siteUrl || feedUrl) || feedUrl;
      const guid = String(item['@_rdf:about'] || link || `${feedUrl}#${idx}`);
      const rawContent = extractText(item['content:encoded']) || extractText(item.description) || '';
      const contentHtml = sanitizeHtml(rawContent, link);
      return {
        guid,
        url: link,
        title: decodeHtmlEntities(extractText(item.title).trim() || 'Untitled'),
        author: extractText(item['dc:creator']).trim() || null,
        summary: createSummary(contentHtml),
        contentHtml,
        thumbnailUrl: extractFirstImageUrl(contentHtml, link),
        publishedAt: parseDate(item['dc:date']),
      };
    });

    return {
      title: decodeHtmlEntities(extractText(channel.title).trim() || new URL(feedUrl).hostname),
      description: extractText(channel.description).trim() || null,
      siteUrl,
      iconUrl: faviconFor(siteUrl, feedUrl),
      articles,
    };
  }

  throw new Error('Unrecognized feed format (expected RSS, Atom, or JSON Feed)');
}

/**
 * Given an HTML webpage, discover RSS/Atom/JSON feed <link rel="alternate"> URLs.
 */
export function discoverFeedUrlsFromHtml(html: string, pageUrl: string): string[] {
  const discovered: string[] = [];
  const linkRegex = /<link\b[^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = linkRegex.exec(html)) !== null) {
    const tag = match[0];
    const relMatch = /\brel\s*=\s*["']([^"']+)["']/i.exec(tag);
    const typeMatch = /\btype\s*=\s*["']([^"']+)["']/i.exec(tag);
    const hrefMatch = /\bhref\s*=\s*["']([^"']+)["']/i.exec(tag);
    if (!relMatch || !typeMatch || !hrefMatch) continue;
    const rel = relMatch[1].toLowerCase();
    const type = typeMatch[1].toLowerCase();
    if (
      rel.split(/\s+/).includes('alternate') &&
      (type.includes('rss') || type.includes('atom') || type.includes('feed+json') || type === 'application/xml')
    ) {
      const resolved = resolveUrl(decodeHtmlEntities(hrefMatch[1]), pageUrl);
      if (resolved && !discovered.includes(resolved)) {
        discovered.push(resolved);
      }
    }
  }
  return discovered;
}
