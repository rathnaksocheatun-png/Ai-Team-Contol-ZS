-- Phase 156: owner-scoped metadata for encrypted whole-run execution artifacts.
-- Binary payloads remain exclusively in a private encrypted object store.

CREATE TABLE task_execution_artifacts (
  id UUID PRIMARY KEY,
  owner_user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  execution_run_id UUID NOT NULL,
  stage_id TEXT NOT NULL CHECK (length(stage_id) BETWEEN 1 AND 128),
  attempt_id UUID NOT NULL,
  provider_profile_id UUID NOT NULL,
  provider_id TEXT NOT NULL CHECK (provider_id IN ('openai','anthropic','google','deepseek','xai')),
  model_id TEXT NOT NULL CHECK (length(model_id) BETWEEN 1 AND 128),
  billing_mode TEXT NOT NULL CHECK (billing_mode IN ('free_tier','paid')),
  object_key TEXT NOT NULL UNIQUE CHECK (object_key ~ '^execution-artifacts/[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}$'),
  sha256 CHAR(64) NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  byte_length BIGINT NOT NULL CHECK (byte_length BETWEEN 1 AND 409600),
  key_version TEXT NOT NULL CHECK (key_version ~ '^[A-Za-z0-9_-]{1,128}$'),
  algorithm TEXT NOT NULL CHECK (algorithm ~ '^[A-Za-z0-9_-]{1,64}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, owner_user_id),
  UNIQUE (attempt_id),
  FOREIGN KEY (execution_run_id, owner_user_id)
    REFERENCES task_execution_runs(id, user_id) ON DELETE RESTRICT,
  FOREIGN KEY (attempt_id, execution_run_id, owner_user_id, stage_id)
    REFERENCES task_execution_stage_attempts(id, execution_run_id, user_id, stage_id) ON DELETE RESTRICT,
  FOREIGN KEY (provider_profile_id, owner_user_id)
    REFERENCES provider_profiles(id, user_id) ON DELETE RESTRICT
);

CREATE INDEX task_execution_artifacts_owner_created_idx
  ON task_execution_artifacts(owner_user_id, created_at DESC);
CREATE INDEX task_execution_artifacts_run_stage_idx
  ON task_execution_artifacts(execution_run_id, owner_user_id, stage_id);

ALTER TABLE task_execution_artifacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_execution_artifacts FORCE ROW LEVEL SECURITY;
CREATE POLICY task_execution_artifacts_owner_only
  ON task_execution_artifacts
  FOR SELECT
  USING (owner_user_id = NULLIF(current_setting('app.authenticated_user_id', true), '')::uuid);
CREATE POLICY task_execution_artifacts_owner_insert
  ON task_execution_artifacts
  FOR INSERT
  WITH CHECK (owner_user_id = NULLIF(current_setting('app.authenticated_user_id', true), '')::uuid);

CREATE FUNCTION prevent_execution_artifact_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Execution artifact metadata is immutable';
END;
$$;
CREATE TRIGGER task_execution_artifacts_immutable
BEFORE UPDATE OR DELETE ON task_execution_artifacts
FOR EACH ROW EXECUTE FUNCTION prevent_execution_artifact_mutation();
