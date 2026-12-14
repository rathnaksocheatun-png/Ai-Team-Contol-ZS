-- Phase 33: short-lived, one-time, owner-bound execution confirmation challenges.
ALTER TABLE task_execution_runs
  ADD CONSTRAINT task_execution_runs_id_user_id_unique UNIQUE (id,user_id);
CREATE TABLE execution_confirmation_challenges (
  token_sha256 CHAR(64) PRIMARY KEY CHECK (token_sha256 ~ '^[a-f0-9]{64}$'),
  user_id UUID NOT NULL,
  run_id UUID NOT NULL,
  plan_sha256 CHAR(64) NOT NULL CHECK (plan_sha256 ~ '^[a-f0-9]{64}$'),
  assignment_sha256 CHAR(64) NOT NULL CHECK (assignment_sha256 ~ '^[a-f0-9]{64}$'),
  created_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  CHECK (expires_at > created_at),
  FOREIGN KEY (run_id,user_id) REFERENCES task_execution_runs(id,user_id) ON DELETE CASCADE
);
CREATE INDEX execution_confirmation_challenges_expiry_idx ON execution_confirmation_challenges(expires_at);
