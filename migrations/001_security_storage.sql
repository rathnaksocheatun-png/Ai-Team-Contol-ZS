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

CREATE TABLE IF NOT EXISTS aitcc_ai_usage_budgets (
  owner_id text NOT NULL,
  provider_id text NOT NULL CHECK (provider_id IN ('openai','anthropic','google','deepseek','xai')),
  period_start date NOT NULL,
  budget_micros bigint NOT NULL CHECK (budget_micros >= 0),
  reserved_micros bigint NOT NULL DEFAULT 0 CHECK (reserved_micros >= 0),
  spent_micros bigint NOT NULL DEFAULT 0 CHECK (spent_micros >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, provider_id, period_start)
);
-- Shared per-owner monthly ceiling across every AI provider.
CREATE TABLE IF NOT EXISTS aitcc_ai_usage_owner_budgets (
  owner_id text NOT NULL,
  period_start date NOT NULL,
  budget_micros bigint NOT NULL CHECK (budget_micros >= 0),
  reserved_micros bigint NOT NULL DEFAULT 0 CHECK (reserved_micros >= 0),
  spent_micros bigint NOT NULL DEFAULT 0 CHECK (spent_micros >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, period_start)
);
-- Preserve existing usage when upgrading from provider-only accounting.
INSERT INTO aitcc_ai_usage_owner_budgets (owner_id,period_start,budget_micros,reserved_micros,spent_micros)
SELECT owner_id,period_start,MIN(budget_micros),SUM(reserved_micros),SUM(spent_micros)
FROM aitcc_ai_usage_budgets
GROUP BY owner_id,period_start
ON CONFLICT (owner_id,period_start) DO UPDATE SET
  budget_micros=LEAST(aitcc_ai_usage_owner_budgets.budget_micros,EXCLUDED.budget_micros),
  reserved_micros=GREATEST(aitcc_ai_usage_owner_budgets.reserved_micros,EXCLUDED.reserved_micros),
  spent_micros=GREATEST(aitcc_ai_usage_owner_budgets.spent_micros,EXCLUDED.spent_micros),
  updated_at=now();

CREATE TABLE IF NOT EXISTS aitcc_ai_usage_reservations (
  reservation_id uuid PRIMARY KEY,
  owner_id text NOT NULL,
  provider_id text NOT NULL,
  period_start date NOT NULL,
  reserved_micros bigint NOT NULL CHECK (reserved_micros > 0),
  actual_micros bigint,
  status text NOT NULL CHECK (status IN ('reserved','settled','released')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (owner_id, provider_id, period_start)
    REFERENCES aitcc_ai_usage_budgets(owner_id, provider_id, period_start)
);
CREATE INDEX IF NOT EXISTS aitcc_ai_usage_owner_period_idx
  ON aitcc_ai_usage_reservations (owner_id, period_start DESC);
CREATE INDEX IF NOT EXISTS aitcc_ai_usage_reservations_owner_active_idx
  ON aitcc_ai_usage_reservations (owner_id, period_start)
  WHERE status = 'reserved';

ALTER TABLE aitcc_tasks ADD COLUMN IF NOT EXISTS worker_lease_token uuid;
ALTER TABLE aitcc_tasks ADD COLUMN IF NOT EXISTS worker_lease_expires_at timestamptz;
ALTER TABLE aitcc_tasks ADD COLUMN IF NOT EXISTS planning_attempts integer NOT NULL DEFAULT 0;
ALTER TABLE aitcc_tasks ADD COLUMN IF NOT EXISTS approval_expires_at timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS aitcc_tasks_id_owner_uidx
  ON aitcc_tasks (id, owner_id);

CREATE TABLE IF NOT EXISTS aitcc_rate_limits (
  scope_key text PRIMARY KEY,
  window_started_at timestamptz NOT NULL,
  request_count integer NOT NULL CHECK (request_count > 0),
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS aitcc_rate_limits_expiry_idx
  ON aitcc_rate_limits (expires_at);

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

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'aitcc_task_audit_owner_task_fk'
      AND conrelid = 'aitcc_task_audit_events'::regclass
  ) THEN
    ALTER TABLE aitcc_task_audit_events
      ADD CONSTRAINT aitcc_task_audit_owner_task_fk
      FOREIGN KEY (task_id, owner_id)
      REFERENCES aitcc_tasks (id, owner_id)
      ON DELETE CASCADE;
  END IF;
END;
$$;
