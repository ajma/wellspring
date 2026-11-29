# Wellspring Reader

A full-stack, multi-user RSS reader built on **Cloudflare Workers**, **Cloudflare D1**, **Hono**, and **React 19** — featuring five reading layouts, per-feed layout memory, and full keyboard navigation.

## Features

- **All 5 Reading Layouts (`1`–`5`)**:
  - `1` **List** — compact rows (Comfort / Compact / Ultra density) with inline article expansion
  - `2` **Expanded** — full articles stacked vertically
  - `3` **Column** — 3-pane desktop split with dedicated reading pane
  - `4` **Card** — responsive visual card grid with overlay article reader
  - `5` **Magazine** — editorial stream with thumbnails and overlay article reader
  - Per-feed, per-folder, and per-tag layout overrides saved automatically
- **Full Keyboard Shortcuts**:
  - `j` / `k` / `Space` / `Shift+Space` / `n` / `p` / `o` / `Enter` / `v` / `b` / `w` / `Esc`
  - `m` (read/unread), `f`/`s` (star), `t` (tag), `Shift+a` (mark all read), `Shift+m` (read below), `Ctrl+m` (read above)
  - `1`–`5` (views), `Shift+1` (unread only), `Shift+2` (all), `+`/`-`/`0` (font size), `u` (toggle sidebar)
  - `Shift+j`/`k`/`n`/`p`/`o`/`x` (sidebar navigation & folder expand/collapse)
  - `.` (Quick Access palette), `g` chords (`g a`, `g f`/`g s`, `g d`, `g u`, `g t`), `/` (search), `r` (refresh), `a` (add feed), `?`/`h` (shortcuts sheet)
- **Full-Text Extraction (Mobilizer)**: Press `w` on any article to fetch and extract the full readable text and cache it in D1.
- **Multi-User Accounts**: PBKDF2-SHA256 salted password hashing and HttpOnly session cookies stored in D1.
- **RSS / Atom / JSON Feed + Auto-Discovery**: Paste any feed URL or plain website URL.
- **Rules & Mute Filters**: Match on title, content, author, or URL (`contains`, `not_contains`, `equals`, `regex`) to auto-mark read, auto-star, auto-tag, or mute articles.
- **OPML 2.0 Import & Export**: Full folder-preserving import and export.
- **Scheduled Background Refresh**: Cloudflare Cron Trigger (`*/15 * * * *`) refreshes stale feeds automatically.

## Local Development

```bash
# 1. Install dependencies
npm install

# 2. Apply local D1 database migrations
npm run db:migrate:local

# 3. Start unified Vite + Cloudflare Workers dev server
npm run dev
```

Open the local URL printed by Vite (default `http://localhost:5173`), create an account, and click **Load starter feeds** or press `a` to subscribe / import OPML.

## Production Deployment (Cloudflare Workers + D1)

```bash
# 1. Create a D1 database on your Cloudflare account
npx wrangler d1 create wellspring-db

# 2. Paste the returned database_id into wrangler.jsonc

# 3. Apply migrations to the remote D1 database
npm run db:migrate:remote

# 4. Build and deploy Worker + static React assets + Cron Trigger
npm run deploy
```

## Scripts

- `npm run dev` — Start Vite + Cloudflare Worker local dev server with Miniflare D1
- `npm run build` — Build Worker bundle and React client assets
- `npm run deploy` — Build and deploy to Cloudflare Workers
- `npm run db:migrate:local` — Apply D1 migrations locally
- `npm run db:migrate:remote` — Apply D1 migrations to remote Cloudflare D1
- `npm run typecheck` — Run TypeScript type check
- `npm test` — Run Vitest unit tests
