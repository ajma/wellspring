import { XMLParser } from 'fast-xml-parser';

export interface OpmlEntry {
  title: string;
  xmlUrl: string;
  htmlUrl: string | null;
  folder: string | null;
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

  const walk = (nodes: unknown[], currentFolder: string | null) => {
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
            folder: currentFolder,
          });
        }
      } else if (children.length > 0) {
        walk(children, title || currentFolder);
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
