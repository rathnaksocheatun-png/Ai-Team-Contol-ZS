-- Phase 48/49: durable retry metadata bound to the exact owner/provider secret.
CREATE TABLE provider_secret_cleanup_jobs (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  provider_id TEXT NOT NULL CHECK (provider_id IN ('openai','anthropic','google','deepseek','xai')),
  secret_ref UUID NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN (
    'profile_save_failed','profile_replace_failed','replaced_secret','profile_removed'
  )),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0 AND attempts <= 8),
  available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_error_code TEXT CHECK (last_error_code IN ('vault_unavailable','secret_delete_failed','secret_still_referenced')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processing','dead_letter')),
  lease_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, secret_ref),
  FOREIGN KEY (secret_ref,user_id,provider_id)
    REFERENCES encrypted_provider_secrets(secret_ref,user_id,provider_id)
    ON DELETE CASCADE
);
CREATE INDEX provider_secret_cleanup_due_idx
  ON provider_secret_cleanup_jobs(status,available_at,created_at);
