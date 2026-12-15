-- Phase 124: transactional outbox for stage-bound provider failover intents.
-- Proposal only; rehearse on disposable PostgreSQL before any approved deployment.
ALTER TABLE task_execution_stages
  ADD CONSTRAINT task_execution_stages_checkpoint_scope_unique
  UNIQUE (checkpoint_id, execution_run_id, user_id, stage_id, role);

CREATE TABLE task_provider_failover_outbox (
  id UUID PRIMARY KEY,
  execution_run_id UUID NOT NULL,
  user_id UUID NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('planner','developer','reviewer','coordinator')),
  stage_id TEXT NOT NULL,
  checkpoint_id UUID NOT NULL,
  expected_assignment_version INTEGER NOT NULL CHECK (expected_assignment_version > 0),
  next_profile_id UUID NOT NULL,
  reason_code TEXT NOT NULL CHECK (reason_code IN ('rate_limited','quota_exceeded')),
  correlation_id TEXT NOT NULL CHECK (length(correlation_id) BETWEEN 1 AND 128),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processed','cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  UNIQUE (execution_run_id, role, correlation_id),
  FOREIGN KEY (execution_run_id, user_id)
    REFERENCES task_execution_runs(id, user_id) ON DELETE CASCADE,
  FOREIGN KEY (checkpoint_id, execution_run_id, user_id, stage_id, role)
    REFERENCES task_execution_stages(checkpoint_id, execution_run_id, user_id, stage_id, role) ON DELETE CASCADE,
  FOREIGN KEY (next_profile_id, user_id)
    REFERENCES provider_profiles(id, user_id) ON DELETE RESTRICT,
  CHECK ((status = 'processed' AND processed_at IS NOT NULL AND cancelled_at IS NULL) OR (status = 'cancelled' AND processed_at IS NULL AND cancelled_at IS NOT NULL) OR (status = 'pending' AND processed_at IS NULL AND cancelled_at IS NULL))
);
CREATE INDEX task_provider_failover_outbox_pending_idx
  ON task_provider_failover_outbox(created_at)
  WHERE status = 'pending';
CREATE INDEX task_provider_failover_outbox_owner_idx
  ON task_provider_failover_outbox(user_id, execution_run_id, created_at DESC);
