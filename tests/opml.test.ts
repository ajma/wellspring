import { describe, it, expect } from 'vitest';
import { extractLeadingFolderEmoji, generateOpml, parseOpml } from '../src/worker/opml';
import { feedRoutes } from '../src/worker/routes/feeds';
import type { Env } from '../src/worker/env';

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
      folderIcon: null,
    });
    expect(parsed[1]).toMatchObject({
      title: 'Lobsters',
      xmlUrl: 'https://lobste.rs/rss',
      folder: null,
      folderIcon: null,
    });
  });

  it('extracts a single leading emoji as folder icon and preserves double-emoji or non-emoji names', () => {
    // Single leading emojis -> extracted into icon
    expect(extractLeadingFolderEmoji('📰 News')).toEqual({ name: 'News', icon: '📰' });
    expect(extractLeadingFolderEmoji('💻Tech')).toEqual({ name: 'Tech', icon: '💻' });
    expect(extractLeadingFolderEmoji('👨‍💻 Engineering')).toEqual({ name: 'Engineering', icon: '👨‍💻' });
    expect(extractLeadingFolderEmoji('🇺🇸 US Politics')).toEqual({ name: 'US Politics', icon: '🇺🇸' });
    expect(extractLeadingFolderEmoji('⚙️ DevOps')).toEqual({ name: 'DevOps', icon: '⚙️' });
    expect(extractLeadingFolderEmoji('1️⃣ Top Picks')).toEqual({ name: 'Top Picks', icon: '1️⃣' });

    // Second emoji after leading emoji (with or without space) -> NOT extracted
    expect(extractLeadingFolderEmoji('🔥🚀 Startups')).toEqual({ name: '🔥🚀 Startups', icon: null });
    expect(extractLeadingFolderEmoji('🔥 🚀 Startups')).toEqual({ name: '🔥 🚀 Startups', icon: null });
    expect(extractLeadingFolderEmoji('🇺🇸🇬🇧 World')).toEqual({ name: '🇺🇸🇬🇧 World', icon: null });

    // Emoji-only or plain ASCII/symbol prefixes -> NOT extracted
    expect(extractLeadingFolderEmoji('📰')).toEqual({ name: '📰', icon: null });
    expect(extractLeadingFolderEmoji('1. Daily Reads')).toEqual({ name: '1. Daily Reads', icon: null });
    expect(extractLeadingFolderEmoji('2026 Tech')).toEqual({ name: '2026 Tech', icon: null });
    expect(extractLeadingFolderEmoji('# General')).toEqual({ name: '# General', icon: null });
    expect(extractLeadingFolderEmoji('© Legal')).toEqual({ name: '© Legal', icon: null });
  });

  it('parses emoji-prefixed OPML folder outlines into folder + folderIcon', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0">
  <body>
    <outline text="📰 News" title="📰 News">
      <outline type="rss" text="Ars" xmlUrl="https://feeds.arstechnica.com/arstechnica/index" />
    </outline>
    <outline text="🔥🚀 Startups" title="🔥🚀 Startups">
      <outline type="rss" text="HN" xmlUrl="https://hnrss.org/frontpage" />
    </outline>
  </body>
</opml>`;

    const entries = parseOpml(xml);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({
      title: 'Ars',
      folder: 'News',
      folderIcon: '📰',
    });
    expect(entries[1]).toMatchObject({
      title: 'HN',
      folder: '🔥🚀 Startups',
      folderIcon: null,
    });
  });

  it('persists extracted emoji as folder icon on POST /opml/import and backfills iconless folders', async () => {
    interface FolderRow {
      id: string;
      user_id: string;
      name: string;
      icon: string | null;
      sort_order: number;
      collapsed: number;
      view_mode: string | null;
    }

    const now = Date.now();
    const folders = new Map<string, FolderRow>([
      [
        'fl-existing-blank',
        { id: 'fl-existing-blank', user_id: 'u-1', name: 'Design', icon: null, sort_order: 0, collapsed: 0, view_mode: null },
      ],
      [
        'fl-existing-custom',
        { id: 'fl-existing-custom', user_id: 'u-1', name: 'Science', icon: '🧪', sort_order: 1, collapsed: 0, view_mode: null },
      ],
    ]);
    const feeds = new Map<string, { id: string; url: string; title: string }>();
    const subs = new Map<string, { id: string; user_id: string; feed_id: string; folder_id: string | null }>();

    const makeStmt = (sql: string) => {
      let binds: unknown[] = [];
      const stmt = {
        bind(...args: unknown[]) {
          binds = args;
          return stmt;
        },
        async first() {
          if (sql.includes('FROM sessions s') && sql.includes('JOIN users u')) {
            return {
              id: 'u-1',
              email: 'reader@example.com',
              username: 'Reader',
              handle: null,
              bio: null,
              profile_public: 0,
              profile_show_blogroll: 0,
              profile_show_starred: 0,
              profile_show_stats: 0,
              is_admin: 0,
              plan: 'plus',
              plan_status: 'active',
              plan_expires_at: null,
              preferences_json: '{}',
              created_at: now,
              expires_at: now + 3_600_000,
            };
          }
          if (sql.includes('SELECT id FROM feeds WHERE url = ?')) {
            for (const f of feeds.values()) {
              if (f.url === String(binds[0])) return { id: f.id };
            }
            return null;
          }
          if (sql.includes('AS cnt') || sql.includes('AS today_count')) {
            return { cnt: 0, today_count: 0 };
          }
          if (sql.includes('starred_count')) {
            return { starred_count: 0, read_later_count: 0 };
          }
          return null;
        },
        async all() {
          if (sql.includes('SELECT f.url') && sql.includes('FROM subscriptions s')) {
            return { results: [] };
          }
          if (sql.includes('FROM folders') && sql.includes('WHERE user_id = ?')) {
            return { results: Array.from(folders.values()).filter((f) => f.user_id === String(binds[0])) };
          }
          return { results: [] };
        },
        async run() {
          if (sql.startsWith('INSERT INTO folders')) {
            const [id, uid, name, icon] = binds;
            folders.set(String(id), {
              id: String(id),
              user_id: String(uid),
              name: String(name),
              icon: icon ? String(icon) : null,
              sort_order: 0,
              collapsed: 0,
              view_mode: null,
            });
          } else if (sql.startsWith('UPDATE folders SET icon = ? WHERE id = ? AND user_id = ?')) {
            const [icon, id, uid] = binds;
            const fl = folders.get(String(id));
            if (fl && fl.user_id === String(uid)) fl.icon = icon ? String(icon) : null;
          } else if (sql.startsWith('INSERT OR IGNORE INTO feeds')) {
            const [id, url, , title] = binds;
            feeds.set(String(id), { id: String(id), url: String(url), title: String(title) });
          } else if (sql.startsWith('INSERT OR IGNORE INTO subscriptions')) {
            const [id, uid, fid, folderId] = binds;
            subs.set(String(id), {
              id: String(id),
              user_id: String(uid),
              feed_id: String(fid),
              folder_id: folderId ? String(folderId) : null,
            });
          }
          return { success: true, meta: { changes: 1 } };
        },
      };
      return stmt;
    };

    const env = {
      DB: { prepare: makeStmt } as unknown as D1Database,
      ANALYTICS_DB: {} as D1Database,
      OPS_DB: {} as D1Database,
      CONTENT_BUCKET: {} as R2Bucket,
      CACHE_KV: undefined as unknown as KVNamespace,
    } as Env;

    const opmlXml = `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0">
  <body>
    <outline text="📰 News">
      <outline type="rss" text="Example News" xmlUrl="https://news.example.com/rss.xml" />
    </outline>
    <outline text="🔥🚀 Startups">
      <outline type="rss" text="Startup Feed" xmlUrl="https://startups.example.com/rss.xml" />
    </outline>
    <outline text="🎨 Design">
      <outline type="rss" text="Design Feed" xmlUrl="https://design.example.com/rss.xml" />
    </outline>
    <outline text="🔬 Science">
      <outline type="rss" text="Science Feed" xmlUrl="https://science.example.com/rss.xml" />
    </outline>
  </body>
</opml>`;

    const res = await feedRoutes.request(
      '/opml/import',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: 'wellspring_session=test-session',
        },
        body: JSON.stringify({ opmlXml, fetchImmediately: false }),
      },
      env
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      imported: number;
      sidebar: { folders: Array<{ name: string; icon: string | null }> };
    };
    expect(body.imported).toBe(4);

    const byName = new Map(Array.from(folders.values()).map((f) => [f.name, f]));
    // Single leading emoji -> stripped from name, stored as icon
    expect(byName.get('News')?.icon).toBe('📰');
    // Double leading emoji -> kept intact in name, no icon extracted
    expect(byName.get('🔥🚀 Startups')?.icon).toBeNull();
    // Existing iconless folder -> backfilled with imported emoji
    expect(byName.get('Design')?.icon).toBe('🎨');
    // Existing folder with custom icon -> custom icon preserved
    expect(byName.get('Science')?.icon).toBe('🧪');
  });
});
