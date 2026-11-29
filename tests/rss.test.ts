import { describe, it, expect } from 'vitest';
import { discoverFeedUrlsFromHtml, parseFeedContent } from '../src/worker/rss';

describe('RSS / Atom / JSON Feed parser', () => {
  it('parses RSS 2.0 with content:encoded, media:thumbnail, and sanitizes scripts', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:media="http://search.yahoo.com/mrss/">
      <channel>
        <title>Example Engineering</title>
        <link>https://example.com</link>
        <description>Deep dives</description>
        <item>
          <guid>post-1</guid>
          <title>Workers &amp; D1 Architecture</title>
          <link>/posts/workers-d1</link>
          <pubDate>Thu, 26 Nov 2026 12:00:00 GMT</pubDate>
          <media:thumbnail url="/img/hero.png" />
          <content:encoded><![CDATA[<p>Hello world</p><script>alert(1)</script><img src="/img/diagram.png" />]]></content:encoded>
        </item>
      </channel>
    </rss>`;

    const feed = parseFeedContent(xml, 'https://example.com/rss.xml');
    expect(feed.title).toBe('Example Engineering');
    expect(feed.articles).toHaveLength(1);
    const a = feed.articles[0];
    expect(a.title).toBe('Workers & D1 Architecture');
    expect(a.url).toBe('https://example.com/posts/workers-d1');
    expect(a.thumbnailUrl).toBe('https://example.com/img/hero.png');
    expect(a.contentHtml).not.toContain('<script>');
    expect(a.contentHtml).toContain('https://example.com/img/diagram.png');
  });

  it('parses Atom 1.0 feeds', () => {
    const atom = `<?xml version="1.0" encoding="utf-8"?>
    <feed xmlns="http://www.w3.org/2005/Atom">
      <title>Atom Journal</title>
      <link href="https://atom.example.org/" rel="alternate" />
      <entry>
        <id>urn:uuid:1234</id>
        <title>Edge Computing Notes</title>
        <link href="https://atom.example.org/edge" rel="alternate" />
        <updated>2026-11-27T08:00:00Z</updated>
        <author><name>Ada Lovelace</name></author>
        <summary>Short summary here.</summary>
      </entry>
    </feed>`;

    const feed = parseFeedContent(atom, 'https://atom.example.org/feed.atom');
    expect(feed.title).toBe('Atom Journal');
    expect(feed.articles[0].author).toBe('Ada Lovelace');
    expect(feed.articles[0].url).toBe('https://atom.example.org/edge');
  });

  it('parses JSON Feed 1.1', () => {
    const json = JSON.stringify({
      version: 'https://jsonfeed.org/version/1.1',
      title: 'JSON Weekly',
      home_page_url: 'https://json.example.net',
      items: [
        {
          id: 'j-1',
          url: 'https://json.example.net/1',
          title: 'First Issue',
          content_html: '<p>Great read</p>',
          image: 'https://json.example.net/cover.jpg',
          date_published: '2026-11-28T00:00:00Z',
        },
      ],
    });
    const feed = parseFeedContent(json, 'https://json.example.net/feed.json');
    expect(feed.title).toBe('JSON Weekly');
    expect(feed.articles[0].thumbnailUrl).toBe('https://json.example.net/cover.jpg');
  });

  it('discovers alternate RSS and Atom links from HTML pages', () => {
    const html = `<html><head>
      <link rel="alternate" type="application/rss+xml" href="/blog/rss.xml" />
      <link rel="alternate" type="application/atom+xml" href="https://cdn.example.com/atom.xml" />
    </head><body></body></html>`;
    const urls = discoverFeedUrlsFromHtml(html, 'https://example.com/blog/');
    expect(urls).toEqual([
      'https://example.com/blog/rss.xml',
      'https://cdn.example.com/atom.xml',
    ]);
  });
});
