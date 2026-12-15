-- Phase 118: durable, owner-scoped provider assignments and failover audit.
-- This migration is a proposal until an explicitly approved database migration run.
-- task_execution_runs(id,user_id) uniqueness is already established by migration 010.
-- Do not recreate that constraint here; PostgreSQL rejects duplicate constraint names.

CREATE TABLE task_provider_assignments (
  execution_run_id UUID NOT NULL,
  user_id UUID NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('planner','developer','reviewer','coordinator')),
  preferred_profile_id UUID NOT NULL,
  active_profile_id UUID NOT NULL,
  billing_mode TEXT NOT NULL CHECK (billing_mode IN ('free_tier','paid')),
  checkpoint_id TEXT CHECK (checkpoint_id IS NULL OR length(checkpoint_id) BETWEEN 1 AND 128),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (execution_run_id, role),
  UNIQUE (execution_run_id, user_id, role),
  FOREIGN KEY (execution_run_id, user_id) REFERENCES task_execution_runs(id,user_id) ON DELETE CASCADE,
  FOREIGN KEY (preferred_profile_id, user_id) REFERENCES provider_profiles(id,user_id) ON DELETE RESTRICT,
  FOREIGN KEY (active_profile_id, user_id) REFERENCES provider_profiles(id,user_id) ON DELETE RESTRICT
);
CREATE INDEX task_provider_assignments_user_idx ON task_provider_assignments(user_id, updated_at DESC);

CREATE TABLE provider_failover_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  execution_run_id UUID NOT NULL,
  user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('planner','developer','reviewer','coordinator')),
  preferred_profile_id UUID NOT NULL,
  previous_profile_id UUID NOT NULL,
  active_profile_id UUID NOT NULL,
  billing_mode TEXT NOT NULL CHECK (billing_mode IN ('free_tier','paid')),
  reason_code TEXT NOT NULL CHECK (reason_code IN ('rate_limited','quota_exceeded','recovered')),
  correlation_id TEXT NOT NULL CHECK (length(correlation_id) BETWEEN 1 AND 128),
  assignment_version INTEGER NOT NULL CHECK (assignment_version > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (execution_run_id, user_id, role)
    REFERENCES task_provider_assignments(execution_run_id, user_id, role) ON DELETE CASCADE,
  FOREIGN KEY (preferred_profile_id, user_id) REFERENCES provider_profiles(id,user_id) ON DELETE RESTRICT,
  FOREIGN KEY (previous_profile_id, user_id) REFERENCES provider_profiles(id,user_id) ON DELETE RESTRICT,
  FOREIGN KEY (active_profile_id, user_id) REFERENCES provider_profiles(id,user_id) ON DELETE RESTRICT,
  UNIQUE (execution_run_id, role, correlation_id)
);
CREATE INDEX provider_failover_events_user_created_idx ON provider_failover_events(user_id, created_at DESC);
CREATE INDEX provider_failover_events_run_idx ON provider_failover_events(execution_run_id, role, created_at DESC);
