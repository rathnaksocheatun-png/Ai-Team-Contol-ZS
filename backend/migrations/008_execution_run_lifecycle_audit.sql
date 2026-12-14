-- Add bounded lifecycle and append-only audit history for execution runs.
ALTER TABLE task_execution_runs DROP CONSTRAINT task_execution_runs_status_check;
ALTER TABLE task_execution_runs ADD CONSTRAINT task_execution_runs_status_check CHECK (status IN ('awaiting_execution_confirmation','queued','running','cancelling','completed','failed','cancelled'));
ALTER TABLE task_execution_runs ADD CONSTRAINT task_execution_runs_id_user_unique UNIQUE(id,user_id);
ALTER TABLE task_execution_runs ADD COLUMN started_at TIMESTAMPTZ;
ALTER TABLE task_execution_runs ADD COLUMN finished_at TIMESTAMPTZ;
ALTER TABLE task_execution_runs ADD COLUMN lease_until TIMESTAMPTZ;
ALTER TABLE task_execution_runs ADD COLUMN worker_id TEXT;
ALTER TABLE task_execution_runs ADD COLUMN attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 1);
UPDATE task_execution_runs SET finished_at=cancelled_at WHERE status='cancelled' AND finished_at IS NULL;
ALTER TABLE task_execution_runs ADD CONSTRAINT task_execution_runs_lifecycle_times_check CHECK ((status IN ('running','cancelling') AND started_at IS NOT NULL) OR status NOT IN ('running','cancelling'));
ALTER TABLE task_execution_runs ADD CONSTRAINT task_execution_runs_terminal_time_check CHECK ((status IN ('completed','failed','cancelled') AND finished_at IS NOT NULL AND lease_until IS NULL) OR (status NOT IN ('completed','failed','cancelled') AND finished_at IS NULL));
CREATE TABLE execution_run_events (
 id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 run_id UUID NOT NULL REFERENCES task_execution_runs(id) ON DELETE CASCADE,
 user_id UUID NOT NULL,
 from_status TEXT,
 to_status TEXT NOT NULL CHECK (to_status IN ('awaiting_execution_confirmation','queued','running','cancelling','completed','failed','cancelled')),
 reason TEXT,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 FOREIGN KEY (run_id,user_id) REFERENCES task_execution_runs(id,user_id) ON DELETE CASCADE
);
CREATE INDEX execution_run_events_owner_idx ON execution_run_events(user_id,created_at DESC);
CREATE INDEX task_execution_runs_queue_idx ON task_execution_runs(status,created_at) WHERE status='queued';
