-- Phase 169: atomic, owner-scoped execution authorization and queue admission.
-- This migration is applied only by the disposable PostgreSQL CI job until separately approved.
CREATE TABLE task_execution_authorizations (
  id UUID PRIMARY KEY,
  execution_run_id UUID NOT NULL UNIQUE,
  user_id UUID NOT NULL,
  plan_sha256 CHAR(64) NOT NULL CHECK (plan_sha256 ~ '^[a-f0-9]{64}$'),
  assignment_sha256 CHAR(64) NOT NULL CHECK (assignment_sha256 ~ '^[a-f0-9]{64}$'),
  challenge_sha256 CHAR(64) NOT NULL CHECK (challenge_sha256 ~ '^[a-f0-9]{64}$'),
  policy_version TEXT NOT NULL CHECK (length(policy_version) BETWEEN 1 AND 64),
  acknowledged_no_provider_calls BOOLEAN NOT NULL CHECK (acknowledged_no_provider_calls),
  acknowledged_no_github_writes BOOLEAN NOT NULL CHECK (acknowledged_no_github_writes),
  entitlement_checked_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'admitted' CHECK (status IN ('admitted','revoked','expired')),
  FOREIGN KEY (execution_run_id,user_id) REFERENCES task_execution_runs(id,user_id) ON DELETE CASCADE,
  CHECK (expires_at > created_at)
);
CREATE INDEX task_execution_authorizations_owner_idx
  ON task_execution_authorizations(user_id,created_at DESC);

CREATE TABLE task_execution_admission_outbox (
  id UUID PRIMARY KEY,
  execution_run_id UUID NOT NULL UNIQUE,
  user_id UUID NOT NULL,
  authorization_id UUID NOT NULL UNIQUE REFERENCES task_execution_authorizations(id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL CHECK (event_type='execution.admitted'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ,
  FOREIGN KEY (execution_run_id,user_id) REFERENCES task_execution_runs(id,user_id) ON DELETE CASCADE
);
CREATE INDEX task_execution_admission_outbox_pending_idx
  ON task_execution_admission_outbox(created_at) WHERE published_at IS NULL;
