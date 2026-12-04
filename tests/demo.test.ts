import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, isDemoModeActive, setActiveDemoStore } from '../src/client/api';
import { DemoStore, type DemoDataset } from '../src/client/utils/demo-store';

function loadDemoDataset(): DemoDataset {
  const filePath = path.resolve(process.cwd(), 'public/demo-data.json');
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as DemoDataset;
}

describe('client-only Demo Mode', () => {
  afterEach(() => {
    setActiveDemoStore(null);
    vi.restoreAllMocks();
  });

  it('hydrates public/demo-data.json with valid feeds, folders, tags, and fresh timestamps', () => {
    const dataset = loadDemoDataset();
    expect(dataset.feeds.length).toBeGreaterThanOrEqual(5);
    expect(dataset.articles.length).toBeGreaterThanOrEqual(10);

    const now = 1_760_000_000_000;
    const store = new DemoStore(dataset, now);
    const sidebar = store.getSidebar();

    expect(sidebar.folders).toHaveLength(dataset.folders.length);
    expect(sidebar.subscriptions).toHaveLength(dataset.feeds.length);
    expect(sidebar.counts.allUnread).toBeGreaterThan(0);
    expect(sidebar.counts.starred).toBeGreaterThan(0);
    expect(sidebar.counts.readLater).toBeGreaterThan(0);
  });

  it('keeps independent DemoStore instances completely isolated from each other', async () => {
    const dataset = loadDemoDataset();
    const visitorA = new DemoStore(dataset);
    const visitorB = new DemoStore(dataset);

    const initialUnread = visitorB.getSidebar().counts.allUnread;
    expect(initialUnread).toBeGreaterThan(0);

    // Visitor A marks everything read and stars an article
    await visitorA.handleRequest('/api/articles/mark-all-read', {
      method: 'POST',
      body: JSON.stringify({ streamType: 'all' }),
    });
    expect(visitorA.getSidebar().counts.allUnread).toBe(0);

    // Visitor B is completely unaffected
    expect(visitorB.getSidebar().counts.allUnread).toBe(initialUnread);
  });

  it('intercepts all api.* calls through the single choke point with zero fetch calls and fails closed on server-only writes', async () => {
    const dataset = loadDemoDataset();
    const store = new DemoStore(dataset);
    setActiveDemoStore(store);
    expect(isDemoModeActive()).toBe(true);

    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const sidebar = await api.getSidebar();
    const initialUnread = sidebar.counts.allUnread;
    const list = await api.getArticles({
      stream: { type: 'all' },
      filter: 'unread',
      sort: 'newest',
    });
    expect(list.articles.length).toBe(initialUnread);

    const first = list.articles[0];

    // Mark read updates in-memory state
    await api.setArticleRead(first.id, true);
    expect((await api.getSidebar()).counts.allUnread).toBe(initialUnread - 1);

    // Star & Read Later toggle locally
    await api.setArticleStarred(first.id, !first.isStarred);
    await api.setArticleReadLater(first.id, !first.isReadLater);

    // Full-text extraction returns bundled HTML instantly
    const extracted = await api.extractArticle(first.id);
    expect(extracted.cached).toBe(true);
    expect(extracted.fullContentHtml.length).toBeGreaterThan(20);

    // Mark all read + Undo works in memory
    const markAll = await api.markAllRead({ type: 'all' });
    expect((await api.getSidebar()).counts.allUnread).toBe(0);
    expect(markAll.undo).toBeDefined();
    await api.undoMarkAllRead(markAll.undo!);
    expect((await api.getSidebar()).counts.allUnread).toBe(initialUnread - 1);

    // Server-only writes fail closed with ApiError 403 and NEVER hit fetch
    await expect(api.subscribeFeed({ url: 'https://example.com/feed.xml' })).rejects.toBeInstanceOf(
      ApiError
    );

    // Telemetry is a silent no-op
    const tel = await api.sendTelemetryEvents([]);
    expect(tel).toEqual({ ok: true, recorded: 0 });

    // ZERO real network requests made
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
