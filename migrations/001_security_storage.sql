-- AI Team Control Center: shared security storage
-- Apply with a privileged migration role; application role should receive only
-- the minimum required SELECT/INSERT/DELETE privileges on these tables.

CREATE TABLE IF NOT EXISTS aitcc_sessions (
  key text PRIMARY KEY,
  record jsonb NOT NULL,
  expires_at timestamptz NOT NULL,
  CONSTRAINT aitcc_sessions_key_length CHECK (length(key) BETWEEN 1 AND 256),
  CONSTRAINT aitcc_sessions_record_object CHECK (jsonb_typeof(record) = 'object')
);

CREATE INDEX IF NOT EXISTS aitcc_sessions_expires_at_idx
  ON aitcc_sessions (expires_at);

CREATE TABLE IF NOT EXISTS aitcc_oauth_transactions (
  key text PRIMARY KEY,
  record jsonb NOT NULL,
  expires_at timestamptz NOT NULL,
  CONSTRAINT aitcc_oauth_key_length CHECK (length(key) BETWEEN 1 AND 256),
  CONSTRAINT aitcc_oauth_record_object CHECK (jsonb_typeof(record) = 'object')
);

CREATE INDEX IF NOT EXISTS aitcc_oauth_expires_at_idx
  ON aitcc_oauth_transactions (expires_at);
