-- Phase 15: durable encrypted credential payloads.
-- This table stores AES-256-GCM ciphertext and metadata only; never plaintext API keys.
CREATE TABLE encrypted_provider_secrets (
  secret_ref UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  provider_id TEXT NOT NULL CHECK (provider_id IN ('openai','anthropic','google','deepseek')),
  version SMALLINT NOT NULL CHECK (version = 1),
  algorithm TEXT NOT NULL CHECK (algorithm = 'aes-256-gcm'),
  iv TEXT NOT NULL,
  auth_tag TEXT NOT NULL,
  ciphertext TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX encrypted_provider_secrets_owner_idx
  ON encrypted_provider_secrets(user_id, provider_id);
-- The application vault authenticates user/provider/secret_ref as AES-GCM AAD.
-- Keep VAULT_MASTER_KEY outside PostgreSQL and outside source control.
