import { describe, it, expect } from 'vitest';
import { extractReadableArticle } from '../src/worker/article-extractor';

describe('Full-text article extractor (Readability + LinkeDOM)', () => {
  it('extracts main <article> text, resolves relative URLs, and strips nav/scripts', () => {
    const html = `<!doctype html>
    <html>
      <head><title>Deep Dive</title><script>evil()</script></head>
      <body>
        <header><nav><a href="/">Home</a><a href="/about">About</a></nav></header>
        <main>
          <article>
            <h1>Understanding Edge SQLite</h1>
            <p>Cloudflare D1 brings SQLite directly to the edge, enabling low-latency relational queries for web applications worldwide.</p>
            <p>When paired with Workers Static Assets, a single deployment serves both your React application and its authenticated REST APIs cleanly.</p>
            <figure><img src="/images/arch.png" alt="Architecture" /></figure>
          </article>
        </main>
        <footer>Copyright 2026</footer>
      </body>
    </html>`;

    const extracted = extractReadableArticle(html, 'https://blog.example.com/posts/d1');
    expect(extracted).toContain('Understanding Edge SQLite');
    expect(extracted).toContain('https://blog.example.com/images/arch.png');
    expect(extracted).not.toContain('evil()');
    expect(extracted).not.toContain('Copyright 2026');
  });

  it('handles deeply nested div soup without truncating inner divs', () => {
    const html = `<!doctype html>
    <html>
      <head><title>Nested Div Story</title></head>
      <body>
        <div class="site-shell">
          <div class="sidebar">
            <ul>
              <li><a href="/1">Popular 1</a></li>
              <li><a href="/2">Popular 2</a></li>
              <li><a href="/3">Popular 3</a></li>
              <li><a href="/4">Popular 4</a></li>
            </ul>
          </div>
          <div class="story-body">
            <p>First paragraph of a real news story with enough substance to score strongly in Mozilla Readability across nested containers.</p>
            <div class="callout-wrapper">
              <div class="callout-inner">
                <p>This nested inner paragraph used to break regex-based div extractors because the closing div tag matched early.</p>
              </div>
            </div>
            <p>Final concluding paragraph after the nested callout box, verifying that LinkeDOM and Readability preserve the entire article body cleanly.</p>
          </div>
          <div class="comments-section">
            <p>Random comment noise</p>
          </div>
        </div>
      </body>
    </html>`;

    const extracted = extractReadableArticle(html, 'https://news.example.com/2026/story');
    expect(extracted).toContain('First paragraph of a real news story');
    expect(extracted).toContain('used to break regex-based div extractors');
    expect(extracted).toContain('Final concluding paragraph after the nested callout box');
    expect(extracted).not.toContain('Popular 1');
  });

  it('promotes lazy-loaded data-src images and strips unsafe event handlers', () => {
    const html = `<!doctype html>
    <html>
      <head><title>Lazy Media</title></head>
      <body>
        <article>
          <p>Modern news publishers frequently defer images using data-src attributes and transparent data URI placeholders to speed up initial rendering.</p>
          <p>Our article extractor promotes lazy attributes before Readability runs so figures remain visible when reading inside Wellspring.</p>
          <figure>
            <img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" data-src="/media/photo.jpg" onclick="steal()" alt="Photo" />
            <figcaption>Figure 1: Lazy-loaded diagram</figcaption>
          </figure>
        </article>
      </body>
    </html>`;

    const extracted = extractReadableArticle(html, 'https://media.example.com/article');
    expect(extracted).toContain('https://media.example.com/media/photo.jpg');
    expect(extracted).toContain('Figure 1: Lazy-loaded diagram');
    expect(extracted).not.toContain('onclick');
    expect(extracted).not.toContain('steal()');
  });

  it('returns empty string for blank input', () => {
    expect(extractReadableArticle('', 'https://example.com')).toBe('');
    expect(extractReadableArticle('   ', 'https://example.com')).toBe('');
  });
});
