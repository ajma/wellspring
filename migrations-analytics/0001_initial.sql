-- Wellspring Analytics & Telemetry D1 Schema (dedicated database: wellspring-analytics)
-- Isolated from core reading DB to keep write-heavy engagement telemetry fast and independent.

-- Raw engagement event stream (opens, active read time, outbound clicks, stars, read-later, extractions, subscribes).
-- Keyed by an anonymous period-scoped reader_key (see src/worker/reader-key.ts), never by user_id,
-- and pruned to TELEMETRY_RAW_RETENTION_DAYS by cron maintenance.
CREATE TABLE IF NOT EXISTS telemetry_events (
  id TEXT PRIMARY KEY,
  reader_key TEXT NOT NULL,
  period TEXT NOT NULL,
  event_type TEXT NOT NULL,
  article_id TEXT,
  feed_id TEXT,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  scroll_depth INTEGER,
  surface TEXT,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_te_created_at ON telemetry_events(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_te_article_created ON telemetry_events(article_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_te_feed_created ON telemetry_events(feed_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_te_reader_created ON telemetry_events(reader_key, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_te_type_created ON telemetry_events(event_type, created_at DESC);

-- Daily per-article engagement rollups for O(1) trending & popularity queries
CREATE TABLE IF NOT EXISTS article_engagement_daily (
  article_id TEXT NOT NULL,
  feed_id TEXT NOT NULL,
  day TEXT NOT NULL, -- UTC YYYY-MM-DD
  opens INTEGER NOT NULL DEFAULT 0,
  outbound_clicks INTEGER NOT NULL DEFAULT 0,
  stars INTEGER NOT NULL DEFAULT 0,
  read_laters INTEGER NOT NULL DEFAULT 0,
  extractions INTEGER NOT NULL DEFAULT 0,
  total_read_ms INTEGER NOT NULL DEFAULT 0,
  read_sessions INTEGER NOT NULL DEFAULT 0,
  last_event_at INTEGER NOT NULL,
  PRIMARY KEY (article_id, day)
);

CREATE INDEX IF NOT EXISTS idx_aed_day_last ON article_engagement_daily(day, last_event_at DESC);
CREATE INDEX IF NOT EXISTS idx_aed_feed_day ON article_engagement_daily(feed_id, day);

-- Per-reader per-article rollup so distinct-reader counts and capped dwell time stay accurate
-- without retaining a durable link between an account and what it read. `reader_key` is
-- HMAC(period_salt, user_id); once the period salt expires these rows are unlinkable.
CREATE TABLE IF NOT EXISTS article_reader_engagement (
  article_id TEXT NOT NULL,
  feed_id TEXT NOT NULL,
  period TEXT NOT NULL,
  reader_key TEXT NOT NULL,
  opens INTEGER NOT NULL DEFAULT 0,
  outbound_clicks INTEGER NOT NULL DEFAULT 0,
  stars INTEGER NOT NULL DEFAULT 0,
  read_laters INTEGER NOT NULL DEFAULT 0,
  total_read_ms INTEGER NOT NULL DEFAULT 0,
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  PRIMARY KEY (article_id, period, reader_key)
);

CREATE INDEX IF NOT EXISTS idx_are_article ON article_reader_engagement(article_id, last_seen_at DESC);
CREATE INDEX IF NOT EXISTS idx_are_feed ON article_reader_engagement(feed_id, last_seen_at DESC);
CREATE INDEX IF NOT EXISTS idx_are_reader ON article_reader_engagement(period, reader_key);
CREATE INDEX IF NOT EXISTS idx_are_last_seen ON article_reader_engagement(last_seen_at DESC);

-- Daily per-feed engagement rollups for site recommendation scoring
CREATE TABLE IF NOT EXISTS feed_engagement_daily (
  feed_id TEXT NOT NULL,
  day TEXT NOT NULL, -- UTC YYYY-MM-DD
  opens INTEGER NOT NULL DEFAULT 0,
  outbound_clicks INTEGER NOT NULL DEFAULT 0,
  stars INTEGER NOT NULL DEFAULT 0,
  read_laters INTEGER NOT NULL DEFAULT 0,
  subscribes INTEGER NOT NULL DEFAULT 0,
  total_read_ms INTEGER NOT NULL DEFAULT 0,
  read_sessions INTEGER NOT NULL DEFAULT 0,
  last_event_at INTEGER NOT NULL,
  PRIMARY KEY (feed_id, day)
);

CREATE INDEX IF NOT EXISTS idx_fed_day ON feed_engagement_daily(day, last_event_at DESC);
