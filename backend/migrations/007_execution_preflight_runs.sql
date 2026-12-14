-- Enforce that a preflight run's user owns its task at the database layer.
ALTER TABLE tasks ADD CONSTRAINT tasks_id_user_id_unique UNIQUE (id,user_id);
CREATE TABLE task_execution_runs (
  id UUID PRIMARY KEY,
  task_id UUID NOT NULL,
  user_id UUID NOT NULL,
  github_account_id UUID NOT NULL REFERENCES github_accounts(id) ON DELETE RESTRICT,
  repository_id TEXT NOT NULL,
  repository_full_name TEXT NOT NULL,
  plan_sha256 CHAR(64) NOT NULL,
  assignments JSONB NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('awaiting_execution_confirmation','cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  cancelled_at TIMESTAMPTZ,
  FOREIGN KEY (task_id,user_id) REFERENCES tasks(id,user_id) ON DELETE CASCADE,
  CHECK (expires_at > created_at),
  CHECK ((status = 'cancelled' AND cancelled_at IS NOT NULL) OR (status <> 'cancelled' AND cancelled_at IS NULL))
);
CREATE INDEX task_execution_runs_user_created_idx ON task_execution_runs(user_id, created_at DESC);
CREATE INDEX task_execution_runs_expiry_idx ON task_execution_runs(status, expires_at);
