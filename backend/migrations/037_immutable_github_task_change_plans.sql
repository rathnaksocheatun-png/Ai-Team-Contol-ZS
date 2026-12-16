-- Phase 293: persist owner-bound canonical GitHub dry-run plans for later server verification.
-- Contains file metadata and content digests only; source/file bytes are never stored here.
CREATE TABLE github_task_change_plans (
  id UUID PRIMARY KEY,
  task_id UUID NOT NULL UNIQUE,
  user_id UUID NOT NULL,
  github_account_id UUID NOT NULL,
  repository_id TEXT NOT NULL CHECK (length(repository_id) BETWEEN 1 AND 128),
  repository_full_name TEXT NOT NULL CHECK (length(repository_full_name) BETWEEN 3 AND 255),
  base_ref TEXT NOT NULL CHECK (length(base_ref) BETWEEN 1 AND 200),
  base_sha CHAR(40) NOT NULL CHECK (base_sha ~ '^[a-f0-9]{40}$'),
  plan_sha256 CHAR(64) NOT NULL CHECK (plan_sha256 ~ '^[a-f0-9]{64}$'),
  manifest_sha256 CHAR(64) NOT NULL CHECK (manifest_sha256 ~ '^[a-f0-9]{64}$'),
  plan_payload JSONB NOT NULL CHECK (jsonb_typeof(plan_payload) = 'object'),
  created_at TIMESTAMPTZ NOT NULL,
  FOREIGN KEY (task_id,user_id) REFERENCES tasks(id,user_id) ON DELETE CASCADE,
  FOREIGN KEY (github_account_id,user_id) REFERENCES github_accounts(id,user_id) ON DELETE RESTRICT
);
CREATE INDEX github_task_change_plans_owner_created_idx
  ON github_task_change_plans(user_id,created_at DESC);

CREATE FUNCTION prevent_github_task_change_plan_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Canonical GitHub task change plans are immutable';
END;
$$;
CREATE TRIGGER github_task_change_plans_immutable
  BEFORE UPDATE ON github_task_change_plans
  FOR EACH ROW EXECUTE FUNCTION prevent_github_task_change_plan_update();
