# Wellspring Reader

A full-stack, multi-user RSS reader built on **Cloudflare Workers**, **Cloudflare D1** (two isolated SQLite databases), **Hono**, and **React 19** — featuring five reading layouts, per-feed layout memory, full keyboard navigation, Mozilla Readability full-text extraction, Fever API v3 sync, and built-in telemetry & cost analytics.

## Features

- **All 5 Reading Layouts (`1`–`5`)**:
  - `1` **List** — compact rows (Comfort / Compact / Ultra density) with inline article expansion
  - `2` **Expanded** — full articles stacked vertically
  - `3` **Column** — 3-pane desktop split with resizable list and dedicated reading pane
  - `4` **Card** — responsive visual card grid with overlay article reader
  - `5` **Magazine** — editorial stream with thumbnails and overlay article reader
  - Per-feed, per-folder, per-tag, and per-saved-search layout overrides saved automatically
- **Full-Text Reader (Mozilla Readability + LinkeDOM)**:
  - Press `w` (or click **Full text**) on any article from a partial RSS feed to extract the clean full article and cache it globally in D1
  - Per-feed **Auto full text** toggle loads full articles automatically whenever you open items from that source
- **Keyboard Workflow & Mobile PWA**:
  - Desktop keyboard shortcuts (`j`/`k`, `Space`, `m`, `f`/`s`, `l`, `t`, `w`, `v`/`b`, `Shift+a`, `Shift+m`/`Ctrl+m`, `1`–`5`, `.` Quick Access, `g` chords, `/`, `r`, `a`, `?`)
  - Mobile-friendly touch UI with horizontal swipe between articles, **Mark read on scroll**, **Mark all read** warning (>20 unread) + server-backed **Undo**, and installable PWA manifest & service worker
- **Search, Saved Searches & Automation Rules**:
  - SQLite FTS5 full-text search across title, summary, and author
  - **Saved Searches (Smart Streams)** pinned in the sidebar with live unread counts
  - **Rules & Mute Filters** (`contains`, `not_contains`, `equals`, `regex`) to auto-mark read, star, read-later, tag, or mute incoming articles
- **Third-Party Native App Sync (Fever API v3)**:
  - Connect NetNewsWire, Reeder, Unread, or FeedMe via `/api/fever` with per-user API passwords managed in Preferences
- **Discovery & Reading Telemetry (`wellspring-analytics`)**:
  - Dedicated analytics D1 database tracking opens, active reading dwell time, outbound clicks, stars, and saves
  - Powers **Popular articles** (`24h` / `7d` / `30d`) and personalized **Suggested sites to follow** on the Dashboard and Add Feed modal
- **Multi-User Accounts, Plans & Admin Dashboard**:
  - PBKDF2-SHA256 password hashing and HttpOnly sessions
  - **Free ($0)**, **Plus ($48/yr)**, and **Pro ($89/yr)** tiers with `/pricing`, marketing landing page (`/` & `/home`), and dedicated `/login` / `/signup`
  - **`/admin` Dashboard** with site overview, user/plan management, feed health, live telemetry metrics, and a **Costs & Margins** calculator + scale simulator
- **OPML 2.0 & Scheduled Refresh**:
  - Folder-preserving OPML import/export and Cloudflare Cron Trigger (`*/15 * * * *`) background polling

## Databases

Wellspring uses **two separate Cloudflare D1 databases** configured in `wrangler.jsonc`:

| Binding | Database Name | Migrations Folder | Purpose |
|---|---|---|---|
| `DB` | `wellspring-db` | `migrations/` | Core data: users, sessions, folders, feeds, subscriptions, articles, FTS5 search index, tags, rules, saved searches |
| `ANALYTICS_DB` | `wellspring-analytics` | `migrations-analytics/` | Isolated telemetry: raw click/read-time events and daily/per-user engagement rollups for Popular Articles, Suggested Sites, and `/admin` analytics |

## Local Development

```bash
# 1. Install dependencies
npm install

# 2. Apply local migrations for BOTH D1 databases
npm run db:migrate:local
npm run db:analytics:migrate:local

# 3. (Optional) Configure local dev variables in .dev.vars
# ALLOW_DEV_PLAN_SWITCH=true
# ADMIN_EMAILS=you@example.com

# 4. Start unified Vite + Cloudflare Workers dev server
npm run dev
```

Open `http://localhost:5173`, click **Start reading free** (or go to `/signup`), and load starter feeds or import an OPML file. To preview the marketing home page while signed in, visit `http://localhost:5173/home`.

## Production Deployment (Cloudflare Workers + D1)

```bash
# 1. Create both D1 databases on your Cloudflare account
npx wrangler d1 create wellspring-db
npx wrangler d1 create wellspring-analytics

# 2. Paste both returned database_id values into wrangler.jsonc

# 3. Apply remote migrations to both databases
npm run db:migrate:remote
npm run db:analytics:migrate:remote

# 4. (Optional) Set admin email allowlist secret
npx wrangler secret put ADMIN_EMAILS

# 5. Build and deploy Worker + static React assets + Cron Trigger
npm run deploy
```

## Scripts

- `npm run dev` — Start Vite + Cloudflare Worker local dev server with Miniflare D1
- `npm run build` — Build Worker bundle and React client assets
- `npm run deploy` — Build and deploy to Cloudflare Workers
- `npm run db:migrate:local` — Apply `wellspring-db` migrations locally
- `npm run db:migrate:remote` — Apply `wellspring-db` migrations to remote Cloudflare D1
- `npm run db:analytics:migrate:local` — Apply `wellspring-analytics` migrations locally
- `npm run db:analytics:migrate:remote` — Apply `wellspring-analytics` migrations to remote Cloudflare D1
- `npm run typecheck` — Run TypeScript type check
- `npm test` — Run Vitest unit tests
