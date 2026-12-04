import { describe, expect, it } from 'vitest';
import { proxyFeedIconUrl, resolveSafeImageContentType } from '../src/worker/routes/favicon';

describe('favicon proxy helpers', () => {
  it('rewrites external http/https icon URLs to the cookie-free first-party proxy', () => {
    expect(proxyFeedIconUrl('feed-123', 'https://techcrunch.com/favicon.png')).toBe(
      '/api/favicon/feed-123'
    );
    expect(proxyFeedIconUrl('feed/with spaces', 'http://example.com/icon.ico')).toBe(
      '/api/favicon/feed%2Fwith%20spaces'
    );
  });

  it('preserves null, relative paths, and data URIs without proxying', () => {
    expect(proxyFeedIconUrl('feed-123', null)).toBeNull();
    expect(proxyFeedIconUrl('feed-123', '/icon.svg')).toBe('/icon.svg');
    expect(proxyFeedIconUrl('feed-123', 'data:image/png;base64,abc')).toBe(
      'data:image/png;base64,abc'
    );
  });

  it('allows valid image MIME types and rejects HTML/scripts', () => {
    expect(resolveSafeImageContentType('image/png; charset=binary', 'https://a.com/i.png')).toBe(
      'image/png'
    );
    expect(resolveSafeImageContentType('image/x-icon', 'https://a.com/favicon.ico')).toBe(
      'image/x-icon'
    );
    expect(resolveSafeImageContentType('image/webp', 'https://a.com/icon')).toBe('image/webp');
    expect(
      resolveSafeImageContentType('application/octet-stream', 'https://a.com/favicon.ico?v=1')
    ).toBe('image/x-icon');
    expect(resolveSafeImageContentType('text/html; charset=utf-8', 'https://a.com/404')).toBeNull();
    expect(
      resolveSafeImageContentType('application/javascript', 'https://a.com/evil.js')
    ).toBeNull();
    expect(resolveSafeImageContentType('application/octet-stream', 'https://a.com/file.bin')).toBeNull();
  });
});
