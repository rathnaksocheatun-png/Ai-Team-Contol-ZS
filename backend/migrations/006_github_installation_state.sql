-- Phase 24: repair the account timestamp contract and persist one-time
-- GitHub App installation state. Raw state/browser values are never stored.
ALTER TABLE github_accounts ADD COLUMN connected_at TIMESTAMPTZ NOT NULL DEFAULT now();
CREATE TABLE github_installation_states (
  state_hash CHAR(64) PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  browser_binding_hash CHAR(64) NOT NULL,
  created_at_ms BIGINT NOT NULL,
  expires_at_ms BIGINT NOT NULL,
  CHECK (expires_at_ms > created_at_ms)
);
CREATE INDEX github_installation_states_expiry_idx ON github_installation_states(expires_at_ms);
