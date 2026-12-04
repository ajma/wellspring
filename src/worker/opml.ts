import { XMLParser } from 'fast-xml-parser';
import { sanitizeFolderIcon } from '../shared/types';

export interface OpmlEntry {
  title: string;
  xmlUrl: string;
  htmlUrl: string | null;
  folder: string | null;
  folderIcon: string | null;
}

const graphemeSegmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });

/**
 * Returns true when a single Unicode grapheme cluster represents a visual emoji
 * (pictographic emoji incl. VS16/skin-tone/ZWJ sequences, regional indicator flags,
 * or keycap sequences — while excluding plain ASCII digits/symbols and bare ©/®/™).
 */
function isEmojiGrapheme(grapheme: string): boolean {
  if (!grapheme) return false;
  if (/^\p{Emoji_Presentation}/u.test(grapheme)) return true;
  if (/\p{Extended_Pictographic}/u.test(grapheme)) {
    if (/^[©®™]$/u.test(grapheme)) return false;
    return true;
  }
  if (/^\p{Regional_Indicator}{2}$/u.test(grapheme)) return true;
  if (/^[0-9#*]\uFE0F?\u20E3$/u.test(grapheme)) return true;
  return false;
}

/**
 * If a folder name starts with a single leading emoji (and is NOT immediately
 * followed by a second emoji, ignoring whitespace), extracts that emoji as the
 * folder icon and returns the remaining trimmed name.
 */
export function extractLeadingFolderEmoji(rawFolder: string): {
  name: string;
  icon: string | null;
} {
  const trimmed = rawFolder.trim();
  if (!trimmed) return { name: '', icon: null };

  const segments = Array.from(graphemeSegmenter.segment(trimmed), (s) => s.segment);
  if (segments.length < 2) {
    return { name: trimmed, icon: null };
  }

  const first = segments[0];
  if (!isEmojiGrapheme(first)) {
    return { name: trimmed, icon: null };
  }

  let nextIdx = 1;
  while (nextIdx < segments.length && /^\s+$/u.test(segments[nextIdx])) {
    nextIdx++;
  }

  // Emoji-only folder name or followed by a second emoji -> leave untouched
  if (nextIdx >= segments.length || isEmojiGrapheme(segments[nextIdx])) {
    return { name: trimmed, icon: null };
  }

  const restName = segments.slice(nextIdx).join('').trim();
  const icon = sanitizeFolderIcon(first);
  if (!restName || !icon) {
    return { name: trimmed, icon: null };
  }

  return { name: restName, icon };
}

const opmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  trimValues: true,
  parseTagValue: false,
});

function asArray<T>(val: T | T[] | undefined | null): T[] {
  if (val === undefined || val === null) return [];
  return Array.isArray(val) ? val : [val];
}

export function parseOpml(xml: string): OpmlEntry[] {
  const parsed = opmlParser.parse(xml) as {
    opml?: { body?: { outline?: unknown } };
  };
  const rootOutlines = asArray(parsed?.opml?.body?.outline);
  const results: OpmlEntry[] = [];
  const seen = new Set<string>();

  const walk = (
    nodes: unknown[],
    currentFolder: { name: string; icon: string | null } | null
  ) => {
    for (const node of nodes) {
      if (!node || typeof node !== 'object') continue;
      const rec = node as Record<string, unknown>;
      const xmlUrl = typeof rec['@_xmlUrl'] === 'string' ? rec['@_xmlUrl'].trim() : '';
      const htmlUrl = typeof rec['@_htmlUrl'] === 'string' ? rec['@_htmlUrl'].trim() : null;
      const title = String(rec['@_title'] || rec['@_text'] || '').trim();
      const children = asArray(rec.outline);

      if (xmlUrl) {
        if (!seen.has(xmlUrl)) {
          seen.add(xmlUrl);
          results.push({
            title: title || xmlUrl,
            xmlUrl,
            htmlUrl,
            folder: currentFolder?.name ?? null,
            folderIcon: currentFolder?.icon ?? null,
          });
        }
      } else if (children.length > 0) {
        const nextFolder = title ? extractLeadingFolderEmoji(title) : currentFolder;
        walk(children, nextFolder && nextFolder.name ? nextFolder : currentFolder);
      }
    }
  };

  walk(rootOutlines, null);
  return results;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function generateOpml(
  folders: Array<{ id: string; name: string }>,
  subscriptions: Array<{
    title: string;
    url: string;
    siteUrl: string | null;
    folderId: string | null;
  }>
): string {
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="2.0">',
    '  <head>',
    '    <title>Wellspring Reader Subscriptions</title>',
    `    <dateCreated>${new Date().toUTCString()}</dateCreated>`,
    '  </head>',
    '  <body>',
  ];

  const byFolder = new Map<string | null, typeof subscriptions>();
  for (const sub of subscriptions) {
    const key = sub.folderId ?? null;
    const list = byFolder.get(key) ?? [];
    list.push(sub);
    byFolder.set(key, list);
  }

  for (const folder of folders) {
    const items = byFolder.get(folder.id) ?? [];
    lines.push(
      `    <outline text="${escapeXml(folder.name)}" title="${escapeXml(folder.name)}">`
    );
    for (const sub of items) {
      const htmlAttr = sub.siteUrl ? ` htmlUrl="${escapeXml(sub.siteUrl)}"` : '';
      lines.push(
        `      <outline type="rss" text="${escapeXml(sub.title)}" title="${escapeXml(sub.title)}" xmlUrl="${escapeXml(sub.url)}"${htmlAttr} />`
      );
    }
    lines.push('    </outline>');
  }

  const ungrouped = byFolder.get(null) ?? [];
  for (const sub of ungrouped) {
    const htmlAttr = sub.siteUrl ? ` htmlUrl="${escapeXml(sub.siteUrl)}"` : '';
    lines.push(
      `    <outline type="rss" text="${escapeXml(sub.title)}" title="${escapeXml(sub.title)}" xmlUrl="${escapeXml(sub.url)}"${htmlAttr} />`
    );
  }

  lines.push('  </body>', '</opml>');
  return lines.join('\n');
}
