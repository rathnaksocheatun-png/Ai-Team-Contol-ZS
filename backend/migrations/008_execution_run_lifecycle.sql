-- Phase 31: durable lifecycle metadata for future bounded workers.
ALTER TABLE task_execution_runs DROP CONSTRAINT task_execution_runs_status_check;
ALTER TABLE task_execution_runs
  ADD CONSTRAINT task_execution_runs_status_check
  CHECK (status IN ('awaiting_execution_confirmation','queued','running','cancelling','completed','failed','cancelled'));
ALTER TABLE task_execution_runs
  ADD COLUMN attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 2),
  ADD COLUMN worker_id TEXT,
  ADD COLUMN lease_expires_at TIMESTAMPTZ,
  ADD COLUMN started_at TIMESTAMPTZ,
  ADD COLUMN cancel_requested_at TIMESTAMPTZ,
  ADD COLUMN completed_at TIMESTAMPTZ,
  ADD COLUMN failed_at TIMESTAMPTZ,
  ADD COLUMN failure_code TEXT CHECK (failure_code IS NULL OR failure_code ~ '^[a-z][a-z0-9_]{0,63}$'),
  ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
CREATE INDEX task_execution_runs_queue_idx ON task_execution_runs(created_at) WHERE status='queued';
CREATE INDEX task_execution_runs_lease_idx ON task_execution_runs(lease_expires_at) WHERE status='running';
