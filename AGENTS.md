# AGENTS.md — Wellspring Reader

Instructions and architectural conventions for AI coding agents working in this repository.

## Project Overview

**Wellspring Reader** is a multi-user RSS reader built on **Cloudflare Workers**, **Cloudflare D1**, **Hono**, **React 19**, **Vite 8**, and **Tailwind CSS v4**.

- **Naming convention:**
  - Public/marketing pages (home, auth, pricing, `<title>`): **Wellspring Reader**
  - Short name in code, filenames, slugs, and Worker bindings: `Wellspring` / `wellspring` / `wellspring-core` / `wellspring-analytics` / `wellspring-ops` / `wellspring-content` / `wellspring-cache`

## Stack & Architecture

- **Frontend (`src/client/`)**: React 19 SPA with client-side history routing (`src/client/utils/router.ts`), Tailwind CSS v4 (`src/client/index.css`), and `lucide-react` icons.
  - Public routes: `/` (marketing home when signed out, reader when signed in), `/home` (marketing home anytime), `/login` & `/signup`, `/pricing`.
  - Authenticated routes: `/all`, `/dashboard`, `/starred`, `/read-later`, `/folder/:id`, `/feed/:id`, `/tag/:id`, `/search/:id`, optional `/article/:id` suffix, and `/admin`.
- **Shared (`src/shared/`)**: Pure TypeScript types and logic shared between Worker and Client (`types.ts`, `plans.ts`, `shortcuts.ts`, `admin.ts`, `telemetry.ts`, `costs.ts`).
- **Worker API (`src/worker/`)**: Hono app mounted at `/api/*` (`src/worker/index.ts`) with Cron Trigger (`*/5 * * * *`) for adaptive background feed polling and session cleanup.
  - **Important route-mounting order in `src/worker/index.ts`:** `api.route('/auth', ...)`, `api.route('/fever', ...)`, and `api.route('/greader', ...)` / `api.route('/greader.php', ...)` MUST stay mounted **before** `api.route('/', feedRoutes)` and `api.route('/', rulesAndTagsRoutes)`, because those root-mounted routers register `use('*', requireAuth)` which would otherwise intercept cookie-less routes like `/api/fever` and `/api/greader`.
- **Cloudflare Storage Architecture (`wrangler.jsonc`, with matching `-staging` resources under `env.staging`)**:
  1. `DB` (`wellspring-core`, `migrations/0001_initial.sql`): Core reader data — `users`, `sessions`, `user_daily_usage`, `folders`, `feeds`, `subscriptions`, `articles` (metadata + `has_content`, `has_full_content`, `content_bytes`), `articles_fts` (FTS5 virtual table + sync triggers), `user_articles`, `tags`, `article_tags`, `rules`, `saved_searches`.
  2. `ANALYTICS_DB` (`wellspring-analytics`, `migrations-analytics/0001_initial.sql`): Isolated engagement telemetry — `telemetry_events`, `article_engagement_daily`, `article_reader_engagement`, `feed_engagement_daily`. Powers Popular Articles, Suggested Sites, and `/admin` Telemetry & Costs tabs. **No table in this database may store a `user_id`** — see Reader-Key Anonymization below.
  3. `OPS_DB` (`wellspring-ops`, `migrations-ops/0001_initial.sql`): Isolated admin & operations state — `admin_audit_logs`, `admin_audit_notes`, `app_config`, `support_tickets`, `support_messages`.
  4. `CONTENT_BUCKET` (R2 `wellspring-content`, `src/worker/content-store.ts`): Gzipped permanent archive of heavy article HTML (`articles/{articleId}.json.gz`), fronted by free edge `caches.default` and lazy-loaded on open for List/Card/Magazine views.
  5. `CACHE_KV` (KV `wellspring-cache`, `src/worker/cache.ts`): Read-heavy TTL caches for favicons (`favicon:{feedId}`), `config:app`, Dashboard Popular Articles, and Public Profiles (`/u/:handle`).

## Architecture Docs

Read the relevant doc before changing core subsystems (and update it if you intentionally change an invariant or domain term):
- [GLOSSARY.md](GLOSSARY.md) — canonical domain vocabulary (always use these terms in UI, code, and schema; avoid listed synonyms).
- [DESIGN.md](DESIGN.md) — canonical design system specification (Tone Tiers, tokens, Shell Themes, typography, iconography, components, Dual-Mode UX, and motion; mirrored live at `/design-system` in dev).
- [docs/fetching-and-storage.md](docs/fetching-and-storage.md) — feed fetching, adaptive exponential backoff, manual refresh cooldowns, deduplication, and article storage/read-state invariants.

## Database & Schema Conventions

- **Pre-deploy schema consolidation:** Until production deployment, keep schema definitions consolidated in `migrations/0001_initial.sql`, `migrations-analytics/0001_initial.sql`, and `migrations-ops/0001_initial.sql` rather than creating `0002+` files. When adding a table or column, update `0001_initial.sql` AND apply the matching `ALTER TABLE` / `CREATE TABLE` directly to the local D1 database (`npx wrangler d1 execute wellspring-core --local --command "..."`) so local data is preserved.
- **Key column names to double-check:**
  - `feeds` uses `url` (not `feed_url`) and `last_error` (not `error_count`).
  - `subscriptions.marked_all_read_at` is an O(1) watermark timestamp used by `EFFECTIVE_IS_READ_SQL` in `src/worker/routes/articles.ts`. Any code inserting into `user_articles` (e.g. starring, read-later) MUST preserve effective read state relative to `marked_all_read_at`.
  - Read articles **30+ days old** cannot be marked unread (`MARK_UNREAD_MAX_AGE_MS` in `src/shared/types.ts`), except via immediate `POST /api/articles/undo-mark-all-read`.
- **No automatic article or orphan-feed pruning:** Do NOT add background jobs that delete old articles or feeds. Archive retention is enforced by read-window queries (`getArchiveCutoffMs`), not destructive deletion.

## Reader-Key Anonymization (Analytics Privacy)

Wellspring never stores a durable link between an account and what that account read. This is a
hard invariant, not a preference, and it is enforced by `tests/telemetry-privacy.test.ts`.

- **No `user_id` in `ANALYTICS_DB`.** Engagement rows are keyed by `reader_key = HMAC-SHA256(period_salt, user_id)`
  plus the `period` that salt belongs to (`src/worker/reader-key.ts`). Salts are random per period,
  live only in `CACHE_KV`, and are never archived — once a period's salt expires its rows are
  permanently unlinkable to any account.
- **Period length is one week** (`READER_PERIOD_MS`), chosen to match the `24h`/`7d`/`30d` popularity
  windows: distinct-reader counts are exact for `24h` and `7d`, and may count a returning reader once
  per week across `30d`.
- **No fallback to raw identifiers.** If no salt is obtainable (KV unavailable), the telemetry batch is
  dropped rather than written with a `user_id`.
- **Raw events are short-lived.** `telemetry_events` is pruned to `TELEMETRY_RAW_RETENTION_DAYS` (7) by
  `pruneRawTelemetry` in cron. The anonymous rollups are retained — they are what the product actually
  reads. This prune is permitted; the "no automatic pruning" rule below is scoped to articles and
  orphan feeds in `wellspring-core`, not telemetry.
- **k-anonymity floors** (`src/shared/telemetry.ts`) gate every community surface:
  `MIN_POPULAR_UNIQUE_READERS`, `MIN_SUGGESTION_SUBSCRIBERS`, `MIN_SUGGESTION_OVERLAP_READERS`. Below a
  floor the item is withheld entirely, and suggestion `reason` strings must never name a sub-threshold
  count. On a small instance this intentionally leaves Popular Articles sparse and falls back to
  `CURATED_DIRECTORY` — an empty shelf is the correct output when there is not yet enough traffic to
  anonymize.
- **Per-reader scroll depth is not stored.** `scroll_depth` survives only on the short-lived raw event row.
- **Erasure.** Account deletion calls `purgeReaderAnalytics`, which deletes rows for periods whose salt
  is still live. Rows from expired periods are already anonymous and are intentionally retained as
  aggregate counts; the privacy policy says so explicitly.

Do NOT add a per-user reading profile, a `user_id` column in `ANALYTICS_DB`, or a tier-gated privacy
setting (tracking-for-free-users / opt-out-for-paid). Privacy here is not a plan entitlement.

## Plans & Pricing

- **Annual-only paid billing:** Free (`$0`), Plus (`$48/yr`, `$4/mo` equivalent), Pro (`$89/yr`, `$7.42/mo` equivalent). Do not add monthly billing or "save $X/yr" copy.
- Plan caps and entitlements live in `src/shared/plans.ts` and are enforced in `src/worker/plan-guard.ts`.
- Local dev helpers via `.dev.vars` (gitignored):
  - `ALLOW_DEV_PLAN_SWITCH=true` — enables tier switcher in Preferences & Pricing
  - `ADMIN_EMAILS=you@example.com` — grants `/admin` access

## Key Subsystems & Gotchas

- **Full-text article extractor (`src/worker/article-extractor.ts`)**: Uses `@mozilla/readability` + `linkedom/worker` (LinkeDOM's Workers-native ESM entry) with lazy-image promotion (`data-src` → `src`) and `sanitizeHtml` defense-in-depth.
- **Vitest config (`vitest.config.ts`)**: Intentionally separate from `vite.config.ts` so unit tests do not boot `@cloudflare/vite-plugin` (`workerd`) or collide with the dev server's `node_modules/.vite` cache.
- **Vite dev server cache:** If `npm install` or major config changes leave Vite serving stale dep hashes (`?v=...` timeouts), restart dev with `rm -rf node_modules/.vite && npx vite --port 5173 --host :: --force`.
- **Tailwind CSS v4 cascade (`src/client/index.css`)**: Base element styles like `kbd` MUST stay inside `@layer base`, and reusable helper classes like `.touch-icon-btn` / `.touch-action-btn` / `.touch-row` MUST stay inside `@layer components` so responsive utilities (`hidden`, `md:hidden`, `md:inline-flex`) can override them.
- **Desktop & Mobile Modes (Dual-Mode UX):**
  - The app supports both **desktop mode** (`>= 768px` / `md+`, keyboard-first, persistent sidebar, 3-pane Column view) and **mobile mode** (`< 768px`, touch-first, slide-over sidebar drawer, fullscreen article modal, installable PWA). Every new UI feature MUST be designed and verified for both modes.
  - **App Shell & Workspace Frame default:** Most authenticated screens (e.g., Reader Streams, Settings, Profile, Help, Design System) MUST be built inside the **Workspace Frame** so the **Top Bar** and **Nav Rail** stay visible. Always check with the user before deviating to a standalone full-screen layout that hides the Top Bar and Nav Rail.
  - **Touch target sizing:** Use `.touch-icon-btn`, `.touch-action-btn`, and `.touch-row` (enforcing ≥40–44px tap targets on coarse pointers) and appropriately sized mobile icons (`w-[18px] h-[18px]` / `w-5 h-5`) without bloating desktop mouse density.
  - **Swipe actions:** Preserve and consider touch gestures — e.g., horizontal swipe for prev/next article navigation in `ArticleModal` (`src/client/hooks/useHorizontalSwipe.ts`) — and avoid horizontal-scroll conflicts with swipeable surfaces.
  - **Iconography & shortcut visibility:** Global CSS enforces `svg.lucide { stroke-width: 1.6px; }` with `vector-effect: non-scaling-stroke`. Hide keyboard shortcut hints (`<kbd>`, `Keys` button, `Press ...`) below `md` (768px) and show touch-friendly copy instead.
  - **Article media:** Images in `.article-prose` are capped at `max-width: min(100%, 720px)` and `max-height: min(65vh, 540px)` with `width: auto; height: auto; object-fit: contain;` plus `sizes` clamping in `src/client/utils/format.ts`.
- **Third-Party Sync APIs (`src/worker/routes/greader.ts` & `src/worker/routes/fever.ts`):** Both use SQLite integer `rowid`s for articles and share the dedicated sync password (`fever_api_key`) for Plus & Pro plans. Google Reader API is mounted at `/api/greader` (and `/api/greader.php` alias) with `ClientLogin`, `token`, `user-info`, `subscription/list`, `tag/list`, `unread-count`, `stream/items/ids`, `stream/items/contents`, `stream/contents/*`, `edit-tag`, `mark-all-as-read`, `subscription/edit`, `subscription/quickadd`, `rename-tag`, and `disable-tag`. Fever API matches `/api/fever`, `/api/fever/`, and `/api/fever/*`.

## Testing & Rule Enforcement

- **Enforce rules with automated tests:** Every behavioral rule, security guard, plan cap, or architectural invariant (e.g., feed refresh cooldowns, adaptive backoff, SSRF/payload-size/amplification limits, read-state watermarks, automation rules, and entitlements) **MUST** be backed by automated tests in `tests/*.test.ts` — do not rely on prose docs alone.
- When adding a new rule, fixing a bug, or changing an invariant, add or update the corresponding test(s) in the same change and update the relevant doc in `docs/` if applicable.
- Never weaken, skip, or delete an existing invariant test to make a change pass unless the user explicitly approved changing that rule.

## Verification Checklist

Run after changes before committing:

```bash
npm run typecheck   # tsc --noEmit
npm test            # vitest run (tests/*.test.ts)
npm run build       # builds both wellspring Worker and client bundles
```

For local DB migrations:
```bash
npm run db:migrate:all:local
```

Never commit `.dev.vars`, `.wrangler/`, `dist/`, or `node_modules/`.
