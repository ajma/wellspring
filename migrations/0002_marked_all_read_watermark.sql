-- Wellspring - Per-subscription watermark for O(1) mark-all-read
ALTER TABLE subscriptions ADD COLUMN marked_all_read_at INTEGER;
