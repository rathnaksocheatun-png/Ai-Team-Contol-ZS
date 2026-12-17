-- AI Team Control Center runtime schema.
-- The backend applies equivalent CREATE TABLE statements on startup.
-- This file is provided for manual review and controlled database provisioning.

CREATE TABLE IF NOT EXISTS aitcc_ephemeral_records (
  record_key text PRIMARY KEY,
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS aitcc_ephemeral_records_expiry_idx
  ON aitcc_ephemeral_records (expires_at);

CREATE TABLE IF NOT EXISTS aitcc_github_identities (
  owner_id text NOT NULL,
  account_id text NOT NULL,
  login text NOT NULL,
  display_name text,
  avatar_url text,
  encrypted_access_token jsonb NOT NULL,
  encrypted_refresh_token jsonb,
  token_expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, account_id)
);

CREATE TABLE IF NOT EXISTS aitcc_provider_credentials (
  owner_id text NOT NULL,
  provider_id text NOT NULL CHECK (provider_id IN ('openai','anthropic','google','deepseek','xai')),
  credential_id text NOT NULL,
  encrypted_secret jsonb NOT NULL CHECK (jsonb_typeof(encrypted_secret) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, provider_id, credential_id)
);

CREATE TABLE IF NOT EXISTS aitcc_private_training (
  owner_id text NOT NULL,
  note_id text NOT NULL,
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, note_id)
);

CREATE TABLE IF NOT EXISTS aitcc_tasks (
  id uuid PRIMARY KEY,
  owner_id text NOT NULL,
  github_account_id text NOT NULL,
  github_login text NOT NULL,
  repository text NOT NULL,
  description text NOT NULL,
  status text NOT NULL CHECK (status IN ('queued','planning','awaiting_approval','approved','executing','verifying','completed','failed','cancelled')),
  task_version integer NOT NULL DEFAULT 1 CHECK (task_version > 0),
  idempotency_key uuid NOT NULL,
  plan jsonb,
  approval_digest char(64),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS aitcc_tasks_owner_created_idx
  ON aitcc_tasks (owner_id, created_at DESC);

ALTER TABLE aitcc_tasks ADD COLUMN IF NOT EXISTS worker_lease_token uuid;
ALTER TABLE aitcc_tasks ADD COLUMN IF NOT EXISTS worker_lease_expires_at timestamptz;
ALTER TABLE aitcc_tasks ADD COLUMN IF NOT EXISTS planning_attempts integer NOT NULL DEFAULT 0;


CREATE TABLE IF NOT EXISTS aitcc_task_audit_events (
  event_id uuid PRIMARY KEY,
  owner_id text NOT NULL,
  task_id uuid NOT NULL REFERENCES aitcc_tasks(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(payload) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS aitcc_task_audit_owner_created_idx
  ON aitcc_task_audit_events (owner_id, created_at DESC);
