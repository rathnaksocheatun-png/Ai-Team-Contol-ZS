-- Phase 236: shared, privacy-preserving authentication rate-limit windows.
-- The limiter stores only keyed client-identity digests, never raw IP addresses.
-- Expired rows are pruned in bounded batches by the atomic limiter query.
CREATE TABLE auth_rate_limit_windows (
  client_key_sha256 CHAR(64) NOT NULL
    CHECK (client_key_sha256 ~ '^[a-f0-9]{64}$'),
  action TEXT NOT NULL
    CHECK (action ~ '^[a-z][a-z0-9_-]{0,63}$'),
  window_started_at TIMESTAMPTZ NOT NULL,
  request_count INTEGER NOT NULL CHECK (request_count > 0),
  expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (client_key_sha256, action, window_started_at),
  CHECK (expires_at > window_started_at)
);
CREATE INDEX auth_rate_limit_windows_expiry_idx
  ON auth_rate_limit_windows(expires_at);
