CREATE TABLE IF NOT EXISTS coupon_claims (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE,
  coupon TEXT NOT NULL CHECK (coupon IN ('MARCH20', 'REFER20', 'SPRING20')),
  claimed_at TEXT NOT NULL,
  UNIQUE (email, coupon)
);
CREATE INDEX IF NOT EXISTS coupon_claims_date ON coupon_claims(claimed_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS giveaway_entries (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  entered_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS giveaway_entries_date ON giveaway_entries(entered_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS analytics_totals (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  visits INTEGER NOT NULL DEFAULT 0 CHECK (visits >= 0),
  booking_clicks INTEGER NOT NULL DEFAULT 0 CHECK (booking_clicks >= 0)
);
INSERT OR IGNORE INTO analytics_totals(id) VALUES (1);

CREATE TABLE IF NOT EXISTS email_outbox (
  id TEXT PRIMARY KEY,
  claim_id TEXT NOT NULL REFERENCES coupon_claims(id),
  kind TEXT NOT NULL CHECK (kind IN ('welcome', 'lead')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'sent', 'dead')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TEXT NOT NULL,
  locked_until TEXT,
  lock_token TEXT,
  created_at TEXT NOT NULL,
  sent_at TEXT,
  last_error TEXT,
  UNIQUE (claim_id, kind)
);
CREATE INDEX IF NOT EXISTS email_outbox_due ON email_outbox(status, next_attempt_at, locked_until);

CREATE TABLE IF NOT EXISTS mail_daily_limit (
  day TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS legacy_imports (
  source_id TEXT PRIMARY KEY,
  imported_at TEXT NOT NULL
);
