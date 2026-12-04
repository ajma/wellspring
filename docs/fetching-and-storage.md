# Fetching & Storing Articles

This document describes the architecture, scheduling rules, and storage invariants for feed ingestion and article persistence in Wellspring.

**Primary implementation files:**
- `src/worker/feeds-service.ts` — feed fetching, deduplication, adaptive backoff, and Cron polling
- `src/worker/rss.ts` & `src/worker/sanitize.ts` — RSS 2.0, Atom, and JSON Feed parsing + HTML sanitization
- `src/worker/routes/feeds.ts` — user-initiated refresh, subscribe, and OPML import endpoints
- `src/worker/routes/articles.ts` — article queries, read-state watermark, full-text caching, and archive retention
- `src/worker/newsletters.ts` & `src/worker/routes/newsletters.ts` — Newsletter-to-RSS inbound email routing, MIME parsing, tracking-pixel stripping, and inbox management
- `migrations/0001_initial.sql` — D1 schema and FTS5 sync triggers

---

## 1. Shared vs. Per-User Data Model

Wellspring deduplicates feeds and articles globally across all users to minimize outbound traffic and D1 storage:

| Scope | Tables | Purpose |
| --- | --- | --- |
| **Global (shared)** | `feeds`, `articles`, `articles_fts` | Canonical feed metadata, conditional HTTP cache headers (`etag`, `last_modified`), backoff schedule, sanitized article content, and cached full-text extraction (`full_content_html`). |
| **Per-user** | `subscriptions`, `folders`, `user_articles`, `tags`, `article_tags`, `rules`, `saved_searches` | User-specific titles, folder organization, read/star/read-later/mute state, and `marked_all_read_at` watermarks. |

If 500 users subscribe to the same feed, Wellspring stores **1** `feeds` row, stores each article **once**, and fetches the upstream feed **once** per poll window.

---

## 2. Fetching Pipeline & Concurrency

1. **Concurrency limit (`6`):** Batch refreshes (`refreshStaleFeedsForCron` and `POST /api/feeds/refresh-all`) use `runWithConcurrency(..., 6, ...)` to match Cloudflare Workers' 6 simultaneous outbound connection limit per invocation.
2. **Conditional HTTP (`304 Not Modified`):** All non-admin fetches send `If-None-Match` (`etag`) and `If-Modified-Since` (`last_modified`) with a 12-second timeout. Unchanged feeds return `304`, skipping XML parsing and article writes.
3. **Parsing & sanitization:** `parseFeedContent` supports RSS 2.0, Atom, and JSON Feed. All HTML is sanitized via `sanitizeHtml` before storage, and a plain-text summary + first thumbnail URL are extracted.
4. **Deduplication:** Articles are keyed by `UNIQUE(feed_id, guid)`. Before inserting, `upsertFeedAndArticles` loads the latest 300 existing GUIDs for that feed so `INSERT OR IGNORE` only runs for genuinely new items and user automation rules (`applyRulesForFeedSubscribers`) only fire once per new article.

---

## 3. Adaptive Exponential Backoff (Background Cron)

The Cron Trigger runs every **5 minutes** (`*/5 * * * *` in `wrangler.jsonc`) and processes up to **25** due feeds per tick via `refreshStaleFeedsForCron`.

Each feed maintains four scheduling columns in `feeds`:
- `consecutive_unchanged` — consecutive `304` or 0-new-article fetches
- `consecutive_errors` — consecutive HTTP/network/parse failures
- `last_article_at` — newest observed article timestamp (clamped `<= now`)
- `next_fetch_at` — indexed timestamp of the earliest next background poll

### Backoff rules (`computeNextFeedPoll`)

Base poll intervals come from the highest plan tier subscribed to a feed (`src/shared/plans.ts`):
- **Pro:** 5 minutes
- **Plus:** 15 minutes
- **Free:** 30 minutes

| Fetch outcome | Next interval calculation |
| --- | --- |
| **New articles found (`> 0`)** | Resets `consecutive_unchanged = 0`, `consecutive_errors = 0`. Snaps immediately back to the tier's **base interval**. |
| **Unchanged (`304` or `0` new)** | Increments `consecutive_unchanged` and doubles wait time (`base × 2^n`), capped by how recently the site actually published (`now - last_article_at`):<br>• Published within **48h** → cap **2 hours** (avoids polling news sites all night while recovering fast in the morning)<br>• Quiet **2–14 days** → cap **12 hours**<br>• Quiet **>14 days** or never posted → cap **24 hours** |
| **Error (timeout / 4xx / 5xx / parse)** | Increments `consecutive_errors` and backs off exponentially: **1h → 2h → 4h → 8h → 16h → 24h** cap. |
| **Dormant subscribers only** | If **no subscriber** has `last_active_at` within the last **7 days**, the feed drops to **24-hour** polling regardless of tier. |

### Priority ordering & dormant wake-up
- Cron selects due feeds (`last_fetched_at IS NULL OR next_fetch_at <= now`) ordered by:
  1. Active subscribers before dormant-only feeds (`has_active_sub DESC`)
  2. Highest subscriber tier (`Pro → Plus → Free`)
  3. Most overdue (`next_fetch_at ASC`)
- `users.last_active_at` is updated on register, login, and authenticated requests (throttled to at most once every 15 minutes).
- When a user returns after **>7 days** of dormancy, `wakeUserFeeds` pulls `next_fetch_at` forward for their healthy subscribed feeds so Cron prioritizes them on the next tick — without resetting backoff for routine daily logins.

---

## 4. Manual Refresh Protection (Anti-Abuse, SSRF & Stampede Guard)

User-triggered refreshes (`POST /api/feeds/:id/refresh` and `POST /api/feeds/refresh-all`) and subscriptions (`POST /api/feeds/subscribe`) enforce multiple anti-DDoS and SSRF invariants (verified in `tests/feeds-ddos.test.ts` and `tests/feeds-refresh.test.ts`):

1. **Plan-aligned freshness cooldown:** Both refresh endpoints enforce `PLAN_LIMITS[user.plan].cronPollIntervalMs` (**30m** Free / **15m** Plus / **5m** Pro) against `feeds.last_fetched_at`.
2. **Zero-write fast path:** If a feed was fetched within the cooldown window, `refreshFeedById` skips both the upstream HTTP `fetch()` and all D1 writes, returning `{ skippedFresh: true }` while the API still returns the latest sidebar/articles from D1.
3. **Optimistic stampede claim:** Before calling `fetch()` on a stale feed, `refreshFeedById` executes an atomic conditional `UPDATE feeds SET last_fetched_at = ? WHERE id = ? AND (last_fetched_at IS NULL OR last_fetched_at <= ?)`. If `meta.changes === 0`, another Worker already claimed the feed and this request exits without hitting the publisher.
4. **ETags preserved:** User refreshes always pass `force: false`. Only the admin-only endpoint (`POST /api/admin/feeds/:id/refresh`) passes `force: true` to bypass cooldown and conditional headers when debugging.
5. **Re-subscribe & discovery amplification guards:**
   - `POST /api/feeds/subscribe` reuses an existing `feeds` row directly from D1 (0 outbound fetches) if that URL was already fetched within the user's plan cooldown.
   - HTML feed auto-discovery in `resolveAndFetchFeed` caps candidate fetches at `MAX_DISCOVERY_CANDIDATES = 5` with a 12-second timeout per fetch.
   - `POST /api/feeds/refresh-all` clamps `batchSize` to `<= 20`.
6. **SSRF & response size bomb guards:**
   - `assertSafeFeedUrl` rejects non-`http:`/`https:` schemes and loopback, RFC1918, CGNAT, link-local, cloud metadata (`169.254.169.254`), `.local`/`.internal`, and private IPv6 hosts — both before fetching and after redirects (`res.url`), as well as during OPML import.
   - `readTextWithLimit` caps feed/HTML downloads at `MAX_FEED_BODY_BYTES = 5 MiB` (checking `Content-Length` upfront and aborting chunked streams mid-flight) to prevent Worker OOM/CPU DoS.

---

## 5. Article Storage & Read-State Invariants

These invariants MUST be preserved across all routes and migrations:

1. **No destructive pruning:** Never add background jobs that delete old articles or orphan feeds. Archive retention (30d Free / 365d Plus / permanent Pro) is enforced non-destructively at read time via `getArchiveCutoffMs(plan)`.
2. **Full-text search sync:** `articles_fts` (SQLite FTS5) is kept in sync automatically via `AFTER INSERT / UPDATE / DELETE` triggers in `migrations/0001_initial.sql`.
3. **Full-text extraction cache:** On-demand Readability extraction (`src/worker/article-extractor.ts`) caches sanitized HTML in `articles.full_content_html` (shared across all subscribers of that article).
4. **O(1) Mark All Read watermark:** `subscriptions.marked_all_read_at` marks all articles with `published_at <= marked_all_read_at` as read without writing thousands of `user_articles` rows.
   - `EFFECTIVE_IS_READ_SQL` (`src/worker/routes/articles.ts`) gives explicit `user_articles.is_read` precedence over the watermark.
   - **Critical rule:** Any code inserting or upserting a `user_articles` row (e.g. starring, read-later, muting) MUST preserve the article's effective read state relative to `marked_all_read_at` rather than defaulting `is_read` to `0`.
5. **30-day mark-unread limit:** Read articles older than `MARK_UNREAD_MAX_AGE_MS` (30 days) cannot be marked unread via normal endpoints, except via immediate `POST /api/articles/undo-mark-all-read`.

---

## 6. Newsletter-to-RSS Inbox (Push Email Ingestion)

Pro readers can generate unlimited dedicated email addresses (`nl-<slug>-<rand>@<domain>`, domain configurable via `NEWSLETTER_EMAIL_DOMAIN`, defaulting to the `EMAIL_FROM`/`SUPPORT_EMAIL` domain) stored in `newsletter_inboxes` and backed 1-to-1 by a private `feeds` row (`kind = 'newsletter'`, `url = 'newsletter://<inboxId>'`).

### Inbound routing, DoS protection & parsing (`src/worker/newsletters.ts`)
1. **Strict Worker `email()` router (`routeInboundEmail`):** Only routes explicit `SUPPORT_EMAIL` (including `+subtags`) to Support Inbox (`OPS_DB`, with a 5 MiB size cap and 20/hr per-sender rate limit) and known `newsletter_inboxes.local_part` addresses (supporting `+subaddress` stripping) to `ingestNewsletterEmail`. **Every other unknown recipient** (whether `nl-*`, `info@`, or random dictionary spam) is rejected immediately with SMTP permanent reject (`message.setReject`) so catch-all spam never pollutes Support Inbox or touches R2/MIME parsing.
2. **Pre-MIME daily rate limits & size cap:** Enforces **15 emails/UTC-day per newsletter feed** (`MAX_NEWSLETTER_EMAILS_PER_FEED_DAY`), **200 emails/UTC-day per account** (`MAX_NEWSLETTER_EMAILS_PER_USER_DAY`), and a **5 MiB raw MIME cap** (`MAX_NEWSLETTER_EMAIL_BYTES`). Daily quota is claimed via an atomic conditional `UPDATE newsletter_inboxes ... WHERE daily_count < 15` **before** reading `message.raw` or invoking `postal-mime`, stopping email-flood and duplicate-replay CPU/R2 DoS upfront.
3. **Privacy cleaning:** Strips hidden email preheader blocks (`display:none`, `max-height:0`, `opacity:0`, zero-width spacer floods), MSO conditionals, and 1×1 / ESP open-tracking pixels before running `sanitizeHtml`. Plain-text emails are converted into semantic paragraphs with safe auto-linked `http(s)` URLs.
4. **Deduplication & storage:** Deduplicates by RFC 2822 `Message-ID` (falling back to a SHA-256 fingerprint), stores gzipped bodies in `CONTENT_BUCKET`, inserts metadata into `articles` (auto-indexing into `articles_fts`), and executes `applyRulesForFeedSubscribers`.
5. **Pause vs. Delete / Rotate:**
   - **Paused** or **downgraded (non-Pro)** inboxes silently drop new incoming messages without SMTP hard-bouncing so ESPs do not permanently suppress the address.
   - **Rotating** replaces `local_part` in place so the old address immediately rejects future mail while preserving existing issues, read state, folder placement, and Rules.
   - **Deleting / unsubscribing** removes the `newsletter_inboxes` row (causing future emails to reject) and the `subscriptions` row while preserving any Starred/Read Later issues.

### Isolation & privacy invariants
- **Never HTTP-polled:** `refreshStaleFeedsForCron`, `wakeUserFeeds`, `refreshFeedById`, and `POST /api/feeds/refresh-all` skip `kind = 'newsletter'` feeds.
- **Never leaked publicly:** `recordTelemetryEvents`, `GET /api/discover/popular`, `GET /api/discover/suggestions`, `GET /api/u/:handle` (blogroll & starred), and Admin Telemetry exclude `kind = 'newsletter'` feeds.
- **Valid OPML export:** `GET /api/opml/export` excludes `kind = 'newsletter'` feeds so exported OPML files only contain standard RSS/Atom/JSON Feed URLs.

---

## 7. Future Horizontal Scaling Path

The current single-Worker Cron (`*/5 * * * *`, 25 feeds/tick = 300 fetches/hour) combined with adaptive exponential backoff comfortably supports several hundred active unique feeds.

When total active unique feeds outgrow single-Worker Cron capacity:
1. Convert the Cron handler into a lightweight **dispatcher** that queries due `feed_id`s and enqueues batches to a **Cloudflare Queue** (`FEED_QUEUE`).
2. Add a `queue()` consumer handler in `src/worker/index.ts` that calls `refreshFeedById` with `runWithConcurrency(..., 6, ...)`, letting Cloudflare scale out consumer Workers horizontally with built-in retries.
