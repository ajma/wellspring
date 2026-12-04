import { describe, expect, it, vi } from 'vitest';
import { sha256Hex } from '../src/worker/auth';
import { gunzipJson } from '../src/worker/content-store';
import { refreshFeedById } from '../src/worker/feeds-service';
import {
  MAX_NEWSLETTER_EMAIL_BYTES,
  buildNewsletterAddress,
  buildSampleNewsletterRawMime,
  extractWebViewUrl,
  generateNewsletterLocalPart,
  getNewsletterEmailDomain,
  ingestNewsletterEmail,
  parseRecipientAddress,
  plainTextToNewsletterHtml,
  routeInboundEmail,
  stripNewsletterTrackingAndPreheaders,
} from '../src/worker/newsletters';
import { newsletterRoutes } from '../src/worker/routes/newsletters';
import { recordTelemetryEvents } from '../src/worker/routes/telemetry';
import { buildSettingsUrl, parseSettingsTab } from '../src/client/utils/router';
import {
  DEFAULT_PREFERENCES,
  MAX_NEWSLETTER_EMAILS_PER_FEED_DAY,
  MAX_NEWSLETTER_EMAILS_PER_USER_DAY,
  type PlanTier,
} from '../src/shared/types';
import type { Env } from '../src/worker/env';

function makeRawEmailStream(raw: string): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(raw);
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

interface FeedRecord {
  id: string;
  kind: string;
  url: string;
  site_url: string | null;
  title: string;
  description: string | null;
  icon_url: string | null;
  last_fetched_at: number | null;
  last_error: string | null;
  consecutive_unchanged: number;
  consecutive_errors: number;
  last_article_at: number | null;
  created_at: number;
}

interface InboxRecord {
  id: string;
  user_id: string;
  feed_id: string;
  local_part: string;
  label: string;
  paused: number;
  emails_received: number;
  daily_count_date: string | null;
  daily_count: number;
  last_email_at: number | null;
  last_sender_email: string | null;
  created_at: number;
  updated_at: number;
}

interface SubRecord {
  id: string;
  user_id: string;
  feed_id: string;
  folder_id: string | null;
  custom_title: string | null;
  view_mode: string | null;
  sort_order: number;
  always_extract: number;
  marked_all_read_at: number | null;
  created_at: number;
}

interface ArticleRecord {
  id: string;
  feed_id: string;
  guid: string;
  url: string;
  title: string;
  author: string | null;
  summary: string | null;
  thumbnail_url: string | null;
  has_content: number;
  has_full_content: number;
  content_bytes: number;
  published_at: number;
  created_at: number;
}

async function createNewsletterHarness(initialPlan: PlanTier = 'pro') {
  const token = 'nl-session-token';
  const tokenHash = await sha256Hex(token);
  const userState = {
    id: 'user-pro-1',
    email: 'reader@example.com',
    username: 'Pro Reader',
    plan: initialPlan,
    plan_status: 'active',
    plan_expires_at: null as number | null,
  };

  const feeds = new Map<string, FeedRecord>();
  const inboxes = new Map<string, InboxRecord>();
  const subscriptions = new Map<string, SubRecord>();
  const folders = new Map<string, { id: string; user_id: string; name: string; icon: string | null; sort_order: number; collapsed: number; view_mode: string | null; created_at: number }>();
  const articles = new Map<string, ArticleRecord>();
  const userArticles = new Map<string, { user_id: string; article_id: string; is_starred: number; is_read: number }>();
  const rules: Array<{
    id: string;
    user_id: string;
    name: string;
    enabled: number;
    scope_type: string;
    scope_id: string | null;
    match_mode: string;
    conditions_json: string;
    actions_json: string;
    matches_count: number;
  }> = [];

  const r2Objects = new Map<string, Uint8Array>();
  const opsTickets: Array<{ recipient_email: string; subject: string }> = [];

  const contentBucket = {
    async put(key: string, value: Uint8Array | ArrayBuffer | string) {
      const bytes =
        value instanceof Uint8Array
          ? value
          : value instanceof ArrayBuffer
            ? new Uint8Array(value)
            : new TextEncoder().encode(value);
      r2Objects.set(key, bytes);
    },
    async get(key: string) {
      const bytes = r2Objects.get(key);
      if (!bytes) return null;
      return {
        async arrayBuffer() {
          return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        },
      };
    },
  } as unknown as R2Bucket;

  const coreDb = {
    prepare(sql: string) {
      let binds: unknown[] = [];
      const stmt = {
        bind(...args: unknown[]) {
          binds = args;
          return stmt;
        },
        async first() {
          if (sql.includes('FROM sessions s') && sql.includes('JOIN users u')) {
            if (String(binds[0]) !== tokenHash) return null;
            return {
              session_id: tokenHash,
              expires_at: Date.now() + 3_600_000,
              id: userState.id,
              email: userState.email,
              username: userState.username,
              handle: null,
              bio: null,
              profile_public: 1,
              profile_show_blogroll: 0,
              profile_show_starred: 0,
              profile_show_stats: 0,
              is_admin: 0,
              plan: userState.plan,
              plan_status: userState.plan_status,
              plan_expires_at: userState.plan_expires_at,
              preferences_json: JSON.stringify(DEFAULT_PREFERENCES),
              last_active_at: Date.now(),
              created_at: Date.now() - 86_400_000,
            };
          }
          if (sql.includes('SELECT COUNT(*) AS cnt FROM subscriptions WHERE user_id = ?')) {
            const uid = String(binds[0]);
            let cnt = 0;
            for (const s of subscriptions.values()) if (s.user_id === uid) cnt++;
            return { cnt };
          }
          if (sql.includes('SELECT COUNT(*) AS cnt FROM folders WHERE user_id = ?')) {
            const uid = String(binds[0]);
            let cnt = 0;
            for (const f of folders.values()) if (f.user_id === uid) cnt++;
            return { cnt };
          }
          if (sql.includes('SELECT id FROM folders WHERE user_id = ? AND name = ?')) {
            const [uid, name] = binds;
            for (const f of folders.values()) {
              if (f.user_id === uid && f.name === name) return { id: f.id };
            }
            return null;
          }
          if (sql.includes('SELECT id FROM folders WHERE id = ? AND user_id = ?')) {
            const f = folders.get(String(binds[0]));
            return f && f.user_id === String(binds[1]) ? { id: f.id } : null;
          }
          if (sql.includes('SELECT id FROM newsletter_inboxes WHERE LOWER(local_part) = ?')) {
            const lp = String(binds[0]).toLowerCase();
            for (const ni of inboxes.values()) {
              if (ni.local_part.toLowerCase() === lp) return { id: ni.id };
            }
            return null;
          }
          if (sql.includes('FROM newsletter_inboxes ni') && sql.includes('JOIN users u') && sql.includes('WHERE LOWER(ni.local_part) = ?')) {
            const todayKey = String(binds[0]);
            const lp = String(binds[1]).toLowerCase();
            for (const ni of inboxes.values()) {
              if (ni.local_part.toLowerCase() === lp) {
                let userDaily = 0;
                for (const other of inboxes.values()) {
                  if (other.user_id === ni.user_id && other.daily_count_date === todayKey) {
                    userDaily += other.daily_count;
                  }
                }
                return {
                  ...ni,
                  user_daily_count: userDaily,
                  plan: userState.plan,
                  plan_status: userState.plan_status,
                  plan_expires_at: userState.plan_expires_at,
                };
              }
            }
            return null;
          }
          if (sql.includes('FROM newsletter_inboxes ni') && sql.includes('JOIN subscriptions s') && sql.includes('WHERE ni.id = ? AND ni.user_id = ?')) {
            const ni = inboxes.get(String(binds[0]));
            if (!ni || ni.user_id !== String(binds[1])) return null;
            const sub = Array.from(subscriptions.values()).find(
              (s) => s.feed_id === ni.feed_id && s.user_id === ni.user_id
            );
            if (!sub) return null;
            return {
              ...ni,
              subscription_id: sub.id,
              folder_id: sub.folder_id,
            };
          }
          if (sql.includes('FROM newsletter_inboxes WHERE id = ? AND user_id = ?')) {
            const ni = inboxes.get(String(binds[0]));
            if (!ni || ni.user_id !== String(binds[1])) return null;
            return ni;
          }
          if (sql.includes('SELECT id FROM articles WHERE feed_id = ? AND guid = ?')) {
            const [fid, guid] = binds;
            for (const a of articles.values()) {
              if (a.feed_id === fid && a.guid === guid) return { id: a.id };
            }
            return null;
          }
          if (sql.includes('FROM feeds f') && sql.includes('WHERE f.id = ?')) {
            const f = feeds.get(String(binds[0]));
            if (!f) return null;
            return {
              ...f,
              max_tier_rank: 3,
              max_subscriber_active_at: Date.now(),
            };
          }
          if (sql.includes('starred_count') && sql.includes('read_later_count')) {
            return { starred_count: 0, read_later_count: 0 };
          }
          if (sql.includes('today_count')) {
            return { today_count: articles.size };
          }
          return null;
        },
        async all() {
          if (sql.includes('FROM newsletter_inboxes ni') && sql.includes('JOIN subscriptions s') && sql.includes('WHERE ni.user_id = ?')) {
            const uid = String(binds[0]);
            const rows = Array.from(inboxes.values())
              .filter((ni) => ni.user_id === uid)
              .map((ni) => {
                const sub = Array.from(subscriptions.values()).find(
                  (s) => s.feed_id === ni.feed_id && s.user_id === uid
                );
                return sub
                  ? { ...ni, subscription_id: sub.id, folder_id: sub.folder_id }
                  : null;
              })
              .filter(Boolean);
            return { results: rows };
          }
          if (sql.includes('FROM folders') && sql.includes('WHERE user_id = ?')) {
            const uid = String(binds[0]);
            return { results: Array.from(folders.values()).filter((f) => f.user_id === uid) };
          }
          if (sql.includes('FROM subscriptions s') && sql.includes('JOIN feeds f')) {
            const uid = String(binds[0]);
            const rows = Array.from(subscriptions.values())
              .filter((s) => s.user_id === uid)
              .map((s) => {
                const f = feeds.get(s.feed_id);
                const ni = Array.from(inboxes.values()).find(
                  (x) => x.feed_id === s.feed_id && x.user_id === uid
                );
                return f
                  ? {
                      id: s.id,
                      feed_id: s.feed_id,
                      folder_id: s.folder_id,
                      custom_title: s.custom_title,
                      view_mode: s.view_mode,
                      sort_order: s.sort_order,
                      always_extract: s.always_extract,
                      feed_title: f.title,
                      feed_kind: f.kind,
                      url: f.url,
                      site_url: f.site_url,
                      description: f.description,
                      icon_url: f.icon_url,
                      last_fetched_at: f.last_fetched_at,
                      last_error: f.last_error,
                      newsletter_local_part: ni?.local_part ?? null,
                      newsletter_paused: ni?.paused ?? null,
                    }
                  : null;
              })
              .filter(Boolean);
            return { results: rows };
          }
          if (sql.includes('SELECT a.feed_id, COUNT(*) AS unread_count')) {
            const counts = new Map<string, number>();
            for (const a of articles.values()) {
              counts.set(a.feed_id, (counts.get(a.feed_id) ?? 0) + 1);
            }
            return {
              results: Array.from(counts.entries()).map(([feed_id, unread_count]) => ({
                feed_id,
                unread_count,
              })),
            };
          }
          if (sql.includes('FROM subscriptions s') && sql.includes('JOIN rules r')) {
            const fid = String(binds[0]);
            const results = rules
              .filter((r) => r.enabled === 1)
              .map((r) => {
                const sub = Array.from(subscriptions.values()).find(
                  (s) => s.user_id === r.user_id && s.feed_id === fid
                );
                if (!sub) return null;
                return { ...r, folder_id: sub.folder_id, marked_all_read_at: sub.marked_all_read_at };
              })
              .filter(Boolean);
            return { results };
          }
          if (sql.includes("FROM feeds WHERE id IN") && sql.includes("kind = 'newsletter'")) {
            const ids = new Set(binds.map(String));
            const matching = Array.from(feeds.values())
              .filter((f) => ids.has(f.id) && f.kind === 'newsletter')
              .map((f) => ({ id: f.id }));
            return { results: matching };
          }
          return { results: [] };
        },
        async run() {
          if (sql.startsWith('INSERT INTO folders')) {
            const [id, user_id, name, icon, sort_order, created_at] = binds;
            folders.set(String(id), {
              id: String(id),
              user_id: String(user_id),
              name: String(name),
              icon: icon ? String(icon) : null,
              sort_order: Number(sort_order || 0),
              collapsed: 0,
              view_mode: null,
              created_at: Number(created_at),
            });
            return { success: true, meta: { changes: 1 } };
          }
          if (sql.startsWith('INSERT INTO feeds')) {
            const [id, url, title, description, last_fetched_at, created_at] = binds;
            feeds.set(String(id), {
              id: String(id),
              kind: 'newsletter',
              url: String(url),
              site_url: null,
              title: String(title),
              description: description ? String(description) : null,
              icon_url: null,
              last_fetched_at: Number(last_fetched_at),
              last_error: null,
              consecutive_unchanged: 0,
              consecutive_errors: 0,
              last_article_at: null,
              created_at: Number(created_at),
            });
            return { success: true, meta: { changes: 1 } };
          }
          if (sql.startsWith('INSERT INTO newsletter_inboxes')) {
            const [id, user_id, feed_id, local_part, label, created_at, updated_at] = binds;
            inboxes.set(String(id), {
              id: String(id),
              user_id: String(user_id),
              feed_id: String(feed_id),
              local_part: String(local_part),
              label: String(label),
              paused: 0,
              emails_received: 0,
              daily_count_date: null,
              daily_count: 0,
              last_email_at: null,
              last_sender_email: null,
              created_at: Number(created_at),
              updated_at: Number(updated_at),
            });
            return { success: true, meta: { changes: 1 } };
          }
          if (sql.startsWith('INSERT INTO subscriptions')) {
            const [id, user_id, feed_id, folder_id, created_at] = binds;
            subscriptions.set(String(id), {
              id: String(id),
              user_id: String(user_id),
              feed_id: String(feed_id),
              folder_id: folder_id ? String(folder_id) : null,
              custom_title: null,
              view_mode: null,
              sort_order: 0,
              always_extract: 0,
              marked_all_read_at: null,
              created_at: Number(created_at),
            });
            return { success: true, meta: { changes: 1 } };
          }
          if (sql.startsWith('INSERT OR IGNORE INTO articles')) {
            const [
              id,
              feed_id,
              guid,
              url,
              title,
              author,
              summary,
              thumbnail_url,
              has_content,
              has_full_content,
              content_bytes,
              published_at,
              created_at,
            ] = binds;
            for (const a of articles.values()) {
              if (a.feed_id === feed_id && a.guid === guid) {
                return { success: true, meta: { changes: 0 } };
              }
            }
            articles.set(String(id), {
              id: String(id),
              feed_id: String(feed_id),
              guid: String(guid),
              url: String(url),
              title: String(title),
              author: author ? String(author) : null,
              summary: summary ? String(summary) : null,
              thumbnail_url: thumbnail_url ? String(thumbnail_url) : null,
              has_content: Number(has_content),
              has_full_content: Number(has_full_content),
              content_bytes: Number(content_bytes),
              published_at: Number(published_at),
              created_at: Number(created_at),
            });
            return { success: true, meta: { changes: 1 } };
          }
          if (sql.startsWith('UPDATE newsletter_inboxes') && sql.includes('SET label = ?, paused = ?')) {
            const [label, paused, updated_at, id, uid] = binds;
            const ni = inboxes.get(String(id));
            if (ni && ni.user_id === String(uid)) {
              ni.label = String(label);
              ni.paused = Number(paused);
              ni.updated_at = Number(updated_at);
            }
            return { success: true, meta: { changes: 1 } };
          }
          if (sql.startsWith('UPDATE newsletter_inboxes') && sql.includes('SET local_part = ?')) {
            const [local_part, updated_at, id, uid] = binds;
            const ni = inboxes.get(String(id));
            if (ni && ni.user_id === String(uid)) {
              ni.local_part = String(local_part);
              ni.updated_at = Number(updated_at);
            }
            return { success: true, meta: { changes: 1 } };
          }
          if (sql.startsWith('UPDATE newsletter_inboxes') && sql.includes('SET daily_count_date = ?')) {
            const [todayKey, , updated_at, id, , maxPerDay] = binds;
            const ni = inboxes.get(String(id));
            if (!ni) return { success: true, meta: { changes: 0 } };
            const usedToday = ni.daily_count_date === String(todayKey) ? ni.daily_count : 0;
            if (usedToday >= Number(maxPerDay)) {
              return { success: true, meta: { changes: 0 } };
            }
            ni.daily_count_date = String(todayKey);
            ni.daily_count = usedToday + 1;
            ni.updated_at = Number(updated_at);
            return { success: true, meta: { changes: 1 } };
          }
          if (sql.startsWith('UPDATE newsletter_inboxes') && sql.includes('emails_received = emails_received + 1')) {
            const [last_email_at, last_sender_email, updated_at, id] = binds;
            const ni = inboxes.get(String(id));
            if (ni) {
              ni.emails_received += 1;
              ni.last_email_at = Number(last_email_at);
              if (last_sender_email) ni.last_sender_email = String(last_sender_email);
              ni.updated_at = Number(updated_at);
            }
            return { success: true, meta: { changes: 1 } };
          }
          if (sql.startsWith('UPDATE feeds') && sql.includes('SET title = ?')) {
            const [title, id] = binds;
            const f = feeds.get(String(id));
            if (f) f.title = String(title);
            return { success: true, meta: { changes: 1 } };
          }
          if (sql.startsWith('UPDATE feeds') && sql.includes('SET description = ?')) {
            const [desc, id] = binds;
            const f = feeds.get(String(id));
            if (f) f.description = String(desc);
            return { success: true, meta: { changes: 1 } };
          }
          if (sql.startsWith('UPDATE feeds') && sql.includes('SET last_fetched_at = ?')) {
            const [fetchedAt, pubAt, , id] = binds;
            const f = feeds.get(String(id));
            if (f) {
              f.last_fetched_at = Number(fetchedAt);
              f.last_article_at = Math.max(f.last_article_at ?? 0, Number(pubAt));
            }
            return { success: true, meta: { changes: 1 } };
          }
          if (sql.startsWith('UPDATE subscriptions SET folder_id = ?')) {
            const [folderId, subId, uid] = binds;
            const s = subscriptions.get(String(subId));
            if (s && s.user_id === String(uid)) s.folder_id = folderId ? String(folderId) : null;
            return { success: true, meta: { changes: 1 } };
          }
          if (sql.startsWith('DELETE FROM newsletter_inboxes WHERE id = ? AND user_id = ?')) {
            const ni = inboxes.get(String(binds[0]));
            if (ni && ni.user_id === String(binds[1])) inboxes.delete(ni.id);
            return { success: true, meta: { changes: 1 } };
          }
          if (sql.startsWith('DELETE FROM subscriptions WHERE feed_id = ? AND user_id = ?')) {
            const [fid, uid] = binds;
            for (const [sid, s] of subscriptions.entries()) {
              if (s.feed_id === fid && s.user_id === uid) subscriptions.delete(sid);
            }
            return { success: true, meta: { changes: 1 } };
          }
          if (sql.includes('INSERT INTO user_articles')) {
            const [uid, aid] = binds;
            const key = `${uid}:${aid}`;
            const cur = userArticles.get(key) ?? {
              user_id: String(uid),
              article_id: String(aid),
              is_starred: 0,
              is_read: 0,
            };
            if (sql.includes('is_starred')) cur.is_starred = 1;
            userArticles.set(key, cur);
            return { success: true, meta: { changes: 1 } };
          }
          if (sql.includes('UPDATE rules SET matches_count')) {
            const [inc, ruleId] = binds;
            const r = rules.find((x) => x.id === String(ruleId));
            if (r) r.matches_count += Number(inc || 1);
            return { success: true, meta: { changes: 1 } };
          }
          return { success: true, meta: { changes: 0 } };
        },
      };
      return stmt;
    },
    async batch(stmts: Array<{ run: () => Promise<unknown> }>) {
      const results = [];
      for (const s of stmts) results.push(await s.run());
      return results;
    },
  } as unknown as D1Database;

  const opsDb = {
    prepare(sql: string) {
      let binds: unknown[] = [];
      const stmt = {
        bind(...args: unknown[]) {
          binds = args;
          return stmt;
        },
        async first() {
          if (sql.includes('COALESCE(MAX(ticket_number), 1000)')) return { max_num: 1000 };
          return null;
        },
        async all() {
          return { results: [] };
        },
        async run() {
          if (sql.startsWith('INSERT INTO support_tickets')) {
            opsTickets.push({
              recipient_email: String(binds[4]),
              subject: String(binds[5]),
            });
          }
          return { success: true, meta: { changes: 1 } };
        },
      };
      return stmt;
    },
    async batch(stmts: Array<{ run: () => Promise<unknown> }>) {
      for (const s of stmts) await s.run();
      return [];
    },
  } as unknown as D1Database;

  const env = {
    DB: coreDb,
    OPS_DB: opsDb,
    CONTENT_BUCKET: contentBucket,
    SUPPORT_EMAIL: 'support@wellspring.app',
    NEWSLETTER_EMAIL_DOMAIN: 'news.wellspring.app',
    ALLOW_DEV_PLAN_SWITCH: 'true',
  } as unknown as Env;

  return {
    env,
    token,
    userState,
    feeds,
    inboxes,
    subscriptions,
    articles,
    userArticles,
    rules,
    r2Objects,
    opsTickets,
  };
}

describe('Newsletter-to-RSS helpers & sanitization', () => {
  it('generates readable, unguessable nl-* local parts and resolves domains', () => {
    const lp1 = generateNewsletterLocalPart('Stratechery Daily!');
    const lp2 = generateNewsletterLocalPart('Stratechery Daily!');
    expect(lp1).toMatch(/^nl-stratechery-daily-[a-z2-9]{10}$/);
    expect(lp1).not.toBe(lp2);

    const emojiOnly = generateNewsletterLocalPart('🚀✨');
    expect(emojiOnly).toMatch(/^nl-[a-z2-9]{12}$/);

    expect(
      getNewsletterEmailDomain({ NEWSLETTER_EMAIL_DOMAIN: 'mail.example.org' })
    ).toBe('mail.example.org');
    expect(
      getNewsletterEmailDomain({ EMAIL_FROM: 'noreply@myreader.io' })
    ).toBe('myreader.io');
    expect(getNewsletterEmailDomain({})).toBe('wellspring.app');
    expect(buildNewsletterAddress(lp1, 'news.wellspring.app')).toBe(`${lp1}@news.wellspring.app`);
  });

  it('parses recipient addresses including display names and +subaddress tags', () => {
    expect(parseRecipientAddress('"Reader" <NL-Tech-abc1234567+promo@News.Wellspring.App>')).toEqual({
      email: 'nl-tech-abc1234567+promo@news.wellspring.app',
      localPart: 'nl-tech-abc1234567+promo',
      baseLocalPart: 'nl-tech-abc1234567',
      domain: 'news.wellspring.app',
    });
  });

  it('strips open-tracking pixels, hidden preheaders, and MSO blocks while keeping real content', () => {
    const raw = `
      <!--[if mso]><table><tr><td>Outlook junk</td></tr></table><![endif]-->
      <div style="display:none;max-height:0;opacity:0;">Secret preheader &zwnj;&nbsp;&zwnj;</div>
      <p>Hello subscribers!</p>
      <img src="https://cdn.example.com/hero.jpg" width="600" height="320" alt="Hero" />
      <img src="https://open.substack.com/pub/abc/pixel" width="1" height="1" />
      <img src="https://list-manage.com/track/open.php?u=123" />
      <img src="https://example.com/hidden.png" style="display: none;" />
    `;
    const cleaned = stripNewsletterTrackingAndPreheaders(raw);
    expect(cleaned).toContain('Hello subscribers!');
    expect(cleaned).toContain('https://cdn.example.com/hero.jpg');
    expect(cleaned).not.toContain('Secret preheader');
    expect(cleaned).not.toContain('Outlook junk');
    expect(cleaned).not.toContain('open.substack.com');
    expect(cleaned).not.toContain('list-manage.com');
    expect(cleaned).not.toContain('hidden.png');
  });

  it('converts plain text safely with auto-linked public URLs and blocks private SSRF links', () => {
    const html = plainTextToNewsletterHtml(
      'Check https://example.com/post, and ignore http://127.0.0.1/admin.\n\n<script>alert(1)</script>'
    );
    expect(html).toContain('<a href="https://example.com/post"');
    expect(html).not.toContain('<a href="http://127.0.0.1');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('extracts safe View-in-browser URLs and ignores javascript/private URLs', () => {
    expect(
      extractWebViewUrl('<p><a href="https://news.example.com/issues/42">View this post on the web</a></p>')
    ).toBe('https://news.example.com/issues/42');
    expect(
      extractWebViewUrl('<p><a href="javascript:alert(1)">View in browser</a></p>')
    ).toBeNull();
    expect(
      extractWebViewUrl('<p><a href="http://169.254.169.254/latest">Read online</a></p>')
    ).toBeNull();
  });

  it('routes /settings/newsletters cleanly in client router', () => {
    expect(parseSettingsTab('/settings/newsletters')).toBe('newsletters');
    expect(buildSettingsUrl('newsletters')).toBe('/settings/newsletters');
  });
});

describe('Newsletter-to-RSS API & plan gating', () => {
  it('blocks Free and Plus plans from creating newsletter addresses', async () => {
    for (const tier of ['free', 'plus'] as const) {
      const h = await createNewsletterHarness(tier);
      const res = await newsletterRoutes.fetch(
        new Request('http://localhost/', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `wellspring_session=${h.token}`,
          },
          body: JSON.stringify({ label: 'Stratechery' }),
        }),
        h.env
      );
      expect(res.status).toBe(403);
      const body = (await res.json()) as { code: string; limitType: string; requiredPlan: string };
      expect(body.code).toBe('PLAN_LIMIT_REACHED');
      expect(body.limitType).toBe('newsletters');
      expect(body.requiredPlan).toBe('pro');
    }
  });

  it('supports full Pro lifecycle: create, list, rename, pause, rotate, sample issue, delete', async () => {
    const h = await createNewsletterHarness('pro');

    // 1. Create
    const createRes = await newsletterRoutes.fetch(
      new Request('http://localhost/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: `wellspring_session=${h.token}` },
        body: JSON.stringify({ label: 'Cloudflare Weekly', newFolderName: 'Newsletters' }),
      }),
      h.env
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      inbox: { id: string; feedId: string; address: string; localPart: string; label: string; folderId: string | null };
      sidebar: { subscriptions: Array<{ feedId: string; kind?: string; newsletterAddress?: string | null }> };
    };
    expect(created.inbox.address).toBe(`${created.inbox.localPart}@news.wellspring.app`);
    expect(created.inbox.folderId).toBeTruthy();
    const sidebarSub = created.sidebar.subscriptions.find((s) => s.feedId === created.inbox.feedId);
    expect(sidebarSub?.kind).toBe('newsletter');
    expect(sidebarSub?.newsletterAddress).toBe(created.inbox.address);

    // 2. Send sample issue
    const testRes = await newsletterRoutes.fetch(
      new Request(`http://localhost/${created.inbox.id}/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: `wellspring_session=${h.token}` },
        body: JSON.stringify({}),
      }),
      h.env
    );
    expect(testRes.status).toBe(200);
    const testBody = (await testRes.json()) as { ok: boolean; articleId: string };
    expect(testBody.ok).toBe(true);
    expect(h.articles.has(testBody.articleId)).toBe(true);
    const storedBodyBytes = h.r2Objects.get(`articles/${testBody.articleId}.json.gz`);
    expect(storedBodyBytes).toBeTruthy();
    const decoded = await gunzipJson(storedBodyBytes!);
    expect(decoded?.contentHtml).toContain(created.inbox.address);
    expect(decoded?.contentHtml).not.toContain('list-manage.com/track/open');
    expect(decoded?.contentHtml).not.toContain('Hidden preview text');

    // 3. Pause & rename
    const patchRes = await newsletterRoutes.fetch(
      new Request(`http://localhost/${created.inbox.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: `wellspring_session=${h.token}` },
        body: JSON.stringify({ label: 'CF Edge Dispatch', paused: true }),
      }),
      h.env
    );
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as { inbox: { label: string; paused: boolean } };
    expect(patched.inbox.label).toBe('CF Edge Dispatch');
    expect(patched.inbox.paused).toBe(true);

    // 4. Rotate address
    const oldLocalPart = created.inbox.localPart;
    const rotateRes = await newsletterRoutes.fetch(
      new Request(`http://localhost/${created.inbox.id}/rotate`, {
        method: 'POST',
        headers: { Cookie: `wellspring_session=${h.token}` },
      }),
      h.env
    );
    expect(rotateRes.status).toBe(200);
    const rotated = (await rotateRes.json()) as { inbox: { localPart: string; address: string } };
    expect(rotated.inbox.localPart).not.toBe(oldLocalPart);
    expect(rotated.inbox.address).toContain('@news.wellspring.app');

    // 5. Delete inbox
    const delRes = await newsletterRoutes.fetch(
      new Request(`http://localhost/${created.inbox.id}`, {
        method: 'DELETE',
        headers: { Cookie: `wellspring_session=${h.token}` },
      }),
      h.env
    );
    expect(delRes.status).toBe(200);
    expect(h.inboxes.size).toBe(0);
    expect(h.subscriptions.size).toBe(0);
    // Non-destructive retention invariant: previously delivered article remains in DB
    expect(h.articles.has(testBody.articleId)).toBe(true);
  });
});

describe('Inbound email routing, ingestion & privacy invariants', () => {
  it('ingests newsletter MIME, deduplicates retries, fires Rules, and supports +subaddressing', async () => {
    const h = await createNewsletterHarness('pro');
    const createRes = await newsletterRoutes.fetch(
      new Request('http://localhost/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: `wellspring_session=${h.token}` },
        body: JSON.stringify({ label: 'Tech Brief' }),
      }),
      h.env
    );
    const { inbox } = (await createRes.json()) as {
      inbox: { id: string; feedId: string; localPart: string; address: string };
    };

    // Add a user automation rule that auto-stars issues mentioning "Workers"
    h.rules.push({
      id: 'rule-star-workers',
      user_id: h.userState.id,
      name: 'Star Workers news',
      enabled: 1,
      scope_type: 'feed',
      scope_id: inbox.feedId,
      match_mode: 'all',
      conditions_json: JSON.stringify([{ field: 'title', operator: 'contains', value: 'Workers' }]),
      actions_json: JSON.stringify({ star: true }),
      matches_count: 0,
    });

    const rawMime = buildSampleNewsletterRawMime({
      toAddress: `${inbox.localPart}+weekly@news.wellspring.app`,
      inboxLabel: 'Tech Brief',
      fromName: 'Edge Editor',
      fromEmail: 'editor@edge.dev',
      subject: 'Cloudflare Workers Release #42',
      html: '<p><a href="https://edge.dev/issues/42">View in browser</a></p><p>Big Workers launch!</p><img src="https://open.substack.com/open" width="1" height="1" />',
    });

    const first = await routeInboundEmail(h.env, {
      from: 'bounce@edge.dev',
      to: `${inbox.localPart}+weekly@news.wellspring.app`,
      headers: new Headers({ subject: 'Cloudflare Workers Release #42' }),
      raw: makeRawEmailStream(rawMime),
      rawSize: rawMime.length,
    });

    expect(first.route).toBe('newsletter');
    if (first.route !== 'newsletter') throw new Error('expected newsletter route');
    expect(first.result.status).toBe('ingested');
    const art = h.articles.get(first.result.articleId!);
    expect(art?.title).toBe('Cloudflare Workers Release #42');
    expect(art?.author).toBe('Edge Editor');
    expect(art?.url).toBe('https://edge.dev/issues/42');
    expect(h.inboxes.get(inbox.id)?.emails_received).toBe(1);
    expect(h.inboxes.get(inbox.id)?.last_sender_email).toBe('editor@edge.dev');

    // Rule executed and starred the new article!
    expect(h.userArticles.get(`${h.userState.id}:${art!.id}`)?.is_starred).toBe(1);
    expect(h.rules[0].matches_count).toBe(1);

    // Duplicate delivery with same Message-ID is ignored
    const dup = await routeInboundEmail(h.env, {
      from: 'bounce@edge.dev',
      to: inbox.address,
      headers: new Headers({ subject: 'Cloudflare Workers Release #42' }),
      raw: makeRawEmailStream(rawMime),
      rawSize: rawMime.length,
    });
    expect(dup.route).toBe('newsletter');
    if (dup.route === 'newsletter') {
      expect(dup.result.status).toBe('duplicate');
    }
    expect(h.articles.size).toBe(1);
  });

  it('silently drops paused and downgraded-plan deliveries, rejects oversized & unknown nl-* addresses, and keeps support routing intact', async () => {
    const h = await createNewsletterHarness('pro');
    const createRes = await newsletterRoutes.fetch(
      new Request('http://localhost/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: `wellspring_session=${h.token}` },
        body: JSON.stringify({ label: 'Daily Notes' }),
      }),
      h.env
    );
    const { inbox } = (await createRes.json()) as {
      inbox: { id: string; feedId: string; localPart: string; address: string };
    };

    // 1. Oversized email is rejected
    const rejectOversized = vi.fn();
    const oversized = await ingestNewsletterEmail(h.env, {
      from: 'sender@example.com',
      to: inbox.address,
      headers: new Headers(),
      raw: makeRawEmailStream('Subject: Huge\r\n\r\nhello'),
      rawSize: MAX_NEWSLETTER_EMAIL_BYTES + 1,
      setReject: rejectOversized,
    });
    expect(oversized.status).toBe('rejected');
    expect(rejectOversized).toHaveBeenCalledTimes(1);

    // 2. Paused inbox drops silently without hard-bounce
    h.inboxes.get(inbox.id)!.paused = 1;
    const rejectPaused = vi.fn();
    const pausedRes = await routeInboundEmail(h.env, {
      from: 'sender@example.com',
      to: inbox.address,
      headers: new Headers(),
      raw: makeRawEmailStream('Subject: Hi\r\n\r\nBody'),
      setReject: rejectPaused,
    });
    expect(pausedRes.route).toBe('newsletter');
    if (pausedRes.route === 'newsletter') expect(pausedRes.result.status).toBe('paused');
    expect(rejectPaused).not.toHaveBeenCalled();

    // 3. Downgraded non-Pro owner skips silently without hard-bounce
    h.inboxes.get(inbox.id)!.paused = 0;
    h.userState.plan = 'free';
    const rejectDowngraded = vi.fn();
    const downgradedRes = await routeInboundEmail(h.env, {
      from: 'sender@example.com',
      to: inbox.address,
      headers: new Headers(),
      raw: makeRawEmailStream('Subject: Hi\r\n\r\nBody'),
      setReject: rejectDowngraded,
    });
    expect(downgradedRes.route).toBe('newsletter');
    if (downgradedRes.route === 'newsletter') expect(downgradedRes.result.status).toBe('plan_inactive');
    expect(rejectDowngraded).not.toHaveBeenCalled();

    // 4. Unknown nl-* address is rejected and NEVER leaks into Support Inbox
    const rejectUnknown = vi.fn();
    const unknownRes = await routeInboundEmail(h.env, {
      from: 'spammer@example.com',
      to: 'nl-deleted-9999999999@news.wellspring.app',
      headers: new Headers(),
      raw: makeRawEmailStream('Subject: Buy now\r\n\r\nSpam'),
      setReject: rejectUnknown,
    });
    expect(unknownRes.route).toBe('rejected');
    expect(rejectUnknown).toHaveBeenCalledTimes(1);
    expect(h.opsTickets.length).toBe(0);

    // 5. Support address still routes cleanly to Support Inbox
    const supportRes = await routeInboundEmail(h.env, {
      from: 'reader@example.com',
      to: 'support@wellspring.app',
      headers: new Headers({ subject: 'Need help' }),
      raw: makeRawEmailStream('From: reader@example.com\r\nSubject: Need help\r\n\r\nHello support'),
    });
    expect(supportRes.route).toBe('support');
    expect(h.opsTickets.length).toBe(1);
  });

  it('never HTTP-polls newsletter feeds and excludes them from community telemetry rollups', async () => {
    const h = await createNewsletterHarness('pro');
    const createRes = await newsletterRoutes.fetch(
      new Request('http://localhost/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: `wellspring_session=${h.token}` },
        body: JSON.stringify({ label: 'Private Digest' }),
      }),
      h.env
    );
    const { inbox } = (await createRes.json()) as { inbox: { feedId: string } };

    // 1. refreshFeedById skips newsletter feeds with zero network fetch
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const refreshRes = await refreshFeedById(h.env.DB, inbox.feedId, { force: true });
    expect(refreshRes.skippedFresh).toBe(true);
    expect(refreshRes.error).toBeUndefined();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();

    // 2. recordTelemetryEvents drops events for private newsletter feeds
    const batchSpy = vi.fn(async () => []);
    const mockAnalyticsDb = {
      prepare: () => ({ bind: () => ({}) }),
      batch: batchSpy,
    } as unknown as D1Database;

    const recorded = await recordTelemetryEvents(
      mockAnalyticsDb,
      h.env.DB,
      { period: 'w0', readerKey: 'test-reader-key' },
      [{ eventType: 'article_open', articleId: 'art-private', feedId: inbox.feedId, surface: 'list' }]
    );
    expect(recorded).toBe(0);
    expect(batchSpy).not.toHaveBeenCalled();
  });

  it('enforces 15 emails/day per feed and 200/day per account BEFORE reading message.raw, and resets next UTC day', async () => {
    const h = await createNewsletterHarness('pro');
    const createRes = await newsletterRoutes.fetch(
      new Request('http://localhost/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: `wellspring_session=${h.token}` },
        body: JSON.stringify({ label: 'High Volume Feed' }),
      }),
      h.env
    );
    const { inbox } = (await createRes.json()) as {
      inbox: { id: string; feedId: string; localPart: string; address: string };
    };

    const day1 = Date.UTC(2026, 11, 3, 12, 0, 0);

    // Deliver exactly 15 unique emails on day 1 — all succeed
    for (let i = 1; i <= MAX_NEWSLETTER_EMAILS_PER_FEED_DAY; i++) {
      const rawMime = buildSampleNewsletterRawMime({
        toAddress: inbox.address,
        inboxLabel: 'High Volume Feed',
        subject: `Issue #${i}`,
        now: day1 + i * 1000,
      });
      const res = await routeInboundEmail(
        h.env,
        {
          from: 'news@publisher.test',
          to: inbox.address,
          headers: new Headers({ subject: `Issue #${i}` }),
          raw: makeRawEmailStream(rawMime),
          rawSize: rawMime.length,
        },
        day1 + i * 1000
      );
      expect(res.route).toBe('newsletter');
      if (res.route === 'newsletter') {
        expect(res.result.status).toBe('ingested');
      }
    }
    expect(h.articles.size).toBe(15);

    // 16th email on same UTC day MUST be rejected BEFORE touching message.raw
    const reject16 = vi.fn();
    const rawReadSpy = vi.fn();
    const neverReadStream = {
      getReader() {
        rawReadSpy();
        throw new Error('message.raw should never be read when rate-limited');
      },
    } as unknown as ReadableStream<Uint8Array>;

    const res16 = await routeInboundEmail(
      h.env,
      {
        from: 'news@publisher.test',
        to: inbox.address,
        headers: new Headers({ subject: 'Issue #16' }),
        raw: neverReadStream,
        rawSize: 512,
        setReject: reject16,
      },
      day1 + 60_000
    );
    expect(res16.route).toBe('newsletter');
    if (res16.route === 'newsletter') {
      expect(res16.result.status).toBe('rate_limited');
    }
    expect(reject16).toHaveBeenCalledTimes(1);
    expect(rawReadSpy).not.toHaveBeenCalled();
    expect(h.articles.size).toBe(15);

    // Next UTC day resets the counter and allows delivery again
    const day2 = day1 + 24 * 60 * 60 * 1000;
    const rawDay2 = buildSampleNewsletterRawMime({
      toAddress: inbox.address,
      inboxLabel: 'High Volume Feed',
      subject: 'Next Day Issue',
      now: day2,
    });
    const resDay2 = await routeInboundEmail(
      h.env,
      {
        from: 'news@publisher.test',
        to: inbox.address,
        headers: new Headers({ subject: 'Next Day Issue' }),
        raw: makeRawEmailStream(rawDay2),
        rawSize: rawDay2.length,
      },
      day2
    );
    expect(resDay2.route).toBe('newsletter');
    if (resDay2.route === 'newsletter') {
      expect(resDay2.result.status).toBe('ingested');
    }
    expect(h.inboxes.get(inbox.id)?.daily_count).toBe(1);

    // Per-account 200/day cap across multiple feeds blocks before reading message.raw
    const createRes2 = await newsletterRoutes.fetch(
      new Request('http://localhost/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: `wellspring_session=${h.token}` },
        body: JSON.stringify({ label: 'Second Feed' }),
      }),
      h.env
    );
    const { inbox: inbox2 } = (await createRes2.json()) as {
      inbox: { id: string; address: string };
    };
    // Simulate user already having hit 200 deliveries across inboxes today
    h.inboxes.get(inbox.id)!.daily_count = MAX_NEWSLETTER_EMAILS_PER_USER_DAY;
    const rejectAcct = vi.fn();
    const resAcctCap = await routeInboundEmail(
      h.env,
      {
        from: 'news@publisher.test',
        to: inbox2.address,
        headers: new Headers({ subject: 'Over account cap' }),
        raw: neverReadStream,
        rawSize: 256,
        setReject: rejectAcct,
      },
      day2 + 5_000
    );
    expect(resAcctCap.route).toBe('newsletter');
    if (resAcctCap.route === 'newsletter') {
      expect(resAcctCap.result.status).toBe('rate_limited');
    }
    expect(rejectAcct).toHaveBeenCalledTimes(1);
    expect(rawReadSpy).not.toHaveBeenCalled();
  });

  it('strictly rejects unknown catch-all addresses instead of flooding Support Inbox, while keeping support+tag working', async () => {
    const h = await createNewsletterHarness('pro');

    // Unknown root-domain dictionary spam addresses are rejected and NEVER create support tickets
    for (const spamTo of ['info@wellspring.app', 'sales@wellspring.app', 'random123@wellspring.app']) {
      const rejectSpam = vi.fn();
      const res = await routeInboundEmail(h.env, {
        from: 'bot@spam.test',
        to: spamTo,
        headers: new Headers({ subject: 'Buy SEO' }),
        raw: makeRawEmailStream('Subject: Buy SEO\r\n\r\nSpam'),
        setReject: rejectSpam,
      });
      expect(res.route).toBe('rejected');
      expect(rejectSpam).toHaveBeenCalledTimes(1);
    }
    expect(h.opsTickets.length).toBe(0);

    // Oversized support email is rejected upfront
    const rejectHugeSupport = vi.fn();
    const hugeRes = await routeInboundEmail(h.env, {
      from: 'reader@example.com',
      to: 'support@wellspring.app',
      headers: new Headers({ subject: 'Huge attachment' }),
      raw: makeRawEmailStream('Subject: Huge\r\n\r\nhi'),
      rawSize: MAX_NEWSLETTER_EMAIL_BYTES + 100,
      setReject: rejectHugeSupport,
    });
    expect(hugeRes.route).toBe('rejected');
    expect(rejectHugeSupport).toHaveBeenCalledTimes(1);
    expect(h.opsTickets.length).toBe(0);

    // Explicit support address with +subtag still routes cleanly to Support Inbox
    const plusSupport = await routeInboundEmail(h.env, {
      from: 'reader@example.com',
      to: 'support+billing@wellspring.app',
      headers: new Headers({ subject: 'Billing question' }),
      raw: makeRawEmailStream('From: reader@example.com\r\nSubject: Billing question\r\n\r\nHi'),
    });
    expect(plusSupport.route).toBe('support');
    expect(h.opsTickets.length).toBe(1);
  });
});
