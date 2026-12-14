-- Phase 18: durable OIDC login transactions and opaque server sessions.
-- PKCE verifiers are AES-256-GCM encrypted by the application adapter.
-- Session bearer tokens are never stored; only SHA-256 token hashes are stored.
CREATE TABLE oidc_login_transactions (
  state_hash CHAR(64) PRIMARY KEY,
  nonce TEXT NOT NULL,
  issuer TEXT NOT NULL,
  verifier_iv TEXT NOT NULL,
  verifier_tag TEXT NOT NULL,
  verifier_ciphertext TEXT NOT NULL,
  created_at_ms BIGINT NOT NULL,
  expires_at_ms BIGINT NOT NULL,
  CHECK (expires_at_ms > created_at_ms)
);
CREATE INDEX oidc_login_transactions_expiry_idx ON oidc_login_transactions(expires_at_ms);
CREATE TABLE app_sessions (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  token_hash CHAR(64) NOT NULL UNIQUE,
  issuer TEXT NOT NULL,
  subject TEXT NOT NULL,
  audience TEXT NOT NULL,
  issued_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL,
  revoked_at BIGINT,
  CHECK (expires_at > issued_at)
);
CREATE INDEX app_sessions_user_active_idx ON app_sessions(user_id, expires_at) WHERE revoked_at IS NULL;
CREATE INDEX app_sessions_expiry_idx ON app_sessions(expires_at);
-- Run periodic controlled cleanup for expired login transactions and sessions.
-- Never log state values, PKCE verifiers, session tokens, or token hashes.
