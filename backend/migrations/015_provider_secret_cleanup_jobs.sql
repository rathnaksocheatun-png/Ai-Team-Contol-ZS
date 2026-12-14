-- Phase 48: durable retry metadata for failed encrypted-secret cleanup.
-- This table stores references and bounded status metadata only, never credentials.
CREATE TABLE provider_secret_cleanup_jobs (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  secret_ref UUID NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN (
    'profile_save_failed','profile_replace_failed','replaced_secret','profile_removed'
  )),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_error_code TEXT CHECK (last_error_code IN ('vault_unavailable','secret_delete_failed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, secret_ref)
);
CREATE INDEX provider_secret_cleanup_due_idx
  ON provider_secret_cleanup_jobs(available_at, created_at);
