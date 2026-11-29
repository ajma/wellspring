import { describe, it, expect } from 'vitest';
import { extractReadableArticle } from '../src/worker/mobilizer';

describe('Full-text article mobilizer', () => {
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
});
