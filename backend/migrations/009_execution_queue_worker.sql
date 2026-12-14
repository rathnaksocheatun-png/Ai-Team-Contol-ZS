-- Phase 32: durable queue scheduling and worker heartbeat metadata.
ALTER TABLE task_execution_runs
  ADD COLUMN next_attempt_at TIMESTAMPTZ,
  ADD COLUMN heartbeat_at TIMESTAMPTZ;
CREATE INDEX task_execution_runs_ready_queue_idx
  ON task_execution_runs(COALESCE(next_attempt_at, created_at), created_at)
  WHERE status='queued';
