import { describe, it, expect } from 'vitest';
import { generateOpml, parseOpml } from '../src/worker/opml';

describe('OPML import & export', () => {
  it('round-trips folders and ungrouped feeds accurately', () => {
    const folders = [{ id: 'f1', name: 'Tech & News' }];
    const subs = [
      { title: 'Cloudflare Blog', url: 'https://blog.cloudflare.com/rss/', siteUrl: 'https://blog.cloudflare.com', folderId: 'f1' },
      { title: 'Lobsters', url: 'https://lobste.rs/rss', siteUrl: 'https://lobste.rs', folderId: null },
    ];

    const xml = generateOpml(folders, subs);
    expect(xml).toContain('Tech &amp; News');

    const parsed = parseOpml(xml);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      title: 'Cloudflare Blog',
      xmlUrl: 'https://blog.cloudflare.com/rss/',
      folder: 'Tech & News',
    });
    expect(parsed[1]).toMatchObject({
      title: 'Lobsters',
      xmlUrl: 'https://lobste.rs/rss',
      folder: null,
    });
  });
});
