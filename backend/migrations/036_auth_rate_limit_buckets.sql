-- Phase 237: durable fixed-window authentication rate-limit buckets.
-- Identifiers are one-way hashes; never store raw client identifiers or IPs.
CREATE TABLE auth_rate_limit_buckets (
  bucket_hash CHAR(64) NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('login', 'callback')),
  window_started_at_ms BIGINT NOT NULL,
  attempt_count INTEGER NOT NULL CHECK (attempt_count > 0),
  expires_at_ms BIGINT NOT NULL,
  PRIMARY KEY (bucket_hash, action),
  CHECK (expires_at_ms > window_started_at_ms)
);
CREATE INDEX auth_rate_limit_buckets_expiry_idx
  ON auth_rate_limit_buckets (expires_at_ms);

-- Expired rows may be removed by a separately controlled maintenance job.
-- Do not log raw identifiers, hashes, request headers, or session tokens.
