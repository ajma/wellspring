-- Wellspring Operations & Admin D1 Schema (dedicated database: wellspring-ops)
-- Isolated from core reader DB: admin audit trail, notes, and runtime app configuration.

CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT NOT NULL,
  actor_email TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT,
  target_label TEXT,
  summary TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_created ON admin_audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_action ON admin_audit_logs(action, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_actor ON admin_audit_logs(actor_user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS admin_audit_notes (
  id TEXT PRIMARY KEY,
  audit_log_id TEXT NOT NULL,
  author_user_id TEXT NOT NULL,
  author_email TEXT NOT NULL,
  note TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (audit_log_id) REFERENCES admin_audit_logs(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_audit_notes_log_created ON admin_audit_notes(audit_log_id, created_at ASC);

CREATE TABLE IF NOT EXISTS app_config (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_by_user_id TEXT,
  updated_by_email TEXT,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS support_tickets (
  id TEXT PRIMARY KEY,
  ticket_number INTEGER NOT NULL UNIQUE,
  sender_email TEXT NOT NULL,
  sender_name TEXT,
  recipient_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  normalized_subject TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  source TEXT NOT NULL DEFAULT 'email',
  matched_user_id TEXT,
  unread_count INTEGER NOT NULL DEFAULT 1,
  message_count INTEGER NOT NULL DEFAULT 1,
  last_message_preview TEXT,
  last_message_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_support_tickets_status_time ON support_tickets(status, last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_tickets_sender ON support_tickets(sender_email, last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_tickets_subject ON support_tickets(sender_email, normalized_subject);

CREATE TABLE IF NOT EXISTS support_messages (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL,
  direction TEXT NOT NULL,
  sender_email TEXT NOT NULL,
  sender_name TEXT,
  recipient_email TEXT,
  subject TEXT,
  body_text TEXT NOT NULL,
  body_html TEXT,
  email_message_id TEXT,
  in_reply_to TEXT,
  references_header TEXT,
  attachments_json TEXT NOT NULL DEFAULT '[]',
  delivery_status TEXT,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (ticket_id) REFERENCES support_tickets(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_support_messages_ticket ON support_messages(ticket_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_support_messages_msgid ON support_messages(email_message_id);
