-- Phase 122: durable ordered execution stages and server-issued checkpoints.
-- Proposal only. Do not apply without explicit database approval and rehearsal.

CREATE TABLE task_execution_stages (
  id UUID PRIMARY KEY,
  execution_run_id UUID NOT NULL,
  user_id UUID NOT NULL,
  stage_id TEXT NOT NULL CHECK (length(stage_id) BETWEEN 1 AND 128),
  sequence_no INTEGER NOT NULL CHECK (sequence_no > 0),
  role TEXT NOT NULL CHECK (role IN ('planner','developer','reviewer','coordinator')),
  provider_profile_id UUID NOT NULL,
  idempotency_key TEXT NOT NULL CHECK (length(idempotency_key) BETWEEN 16 AND 128),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','running','completed','failed','cancelled')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 2 CHECK (max_attempts BETWEEN 1 AND 5),
  worker_id TEXT,
  lease_token UUID,
  lease_expires_at TIMESTAMPTZ,
  result_ref TEXT,
  output_digest CHAR(64),
  checkpoint_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (execution_run_id, stage_id),
  UNIQUE (execution_run_id, sequence_no),
  UNIQUE (user_id, idempotency_key),
  UNIQUE (checkpoint_id),
  FOREIGN KEY (execution_run_id, user_id)
    REFERENCES task_execution_runs(id, user_id) ON DELETE CASCADE,
  FOREIGN KEY (provider_profile_id, user_id)
    REFERENCES provider_profiles(id, user_id) ON DELETE RESTRICT,
  CHECK (
    (status = 'running' AND worker_id IS NOT NULL AND lease_token IS NOT NULL AND lease_expires_at IS NOT NULL)
    OR
    (status <> 'running' AND worker_id IS NULL AND lease_token IS NULL AND lease_expires_at IS NULL)
  ),
  CHECK (
    (status = 'completed' AND result_ref IS NOT NULL AND output_digest IS NOT NULL
      AND checkpoint_id IS NOT NULL AND completed_at IS NOT NULL)
    OR
    (status <> 'completed' AND checkpoint_id IS NULL)
  )
);

CREATE INDEX task_execution_stages_run_order_idx
  ON task_execution_stages(execution_run_id, sequence_no);
CREATE INDEX task_execution_stages_lease_idx
  ON task_execution_stages(status, lease_expires_at)
  WHERE status = 'running';
CREATE INDEX task_execution_stages_owner_updated_idx
  ON task_execution_stages(user_id, updated_at DESC);
