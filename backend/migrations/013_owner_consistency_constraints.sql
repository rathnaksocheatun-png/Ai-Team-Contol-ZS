-- Phase 46: enforce same-owner relationships at the database boundary.
-- This migration deliberately fails if existing rows violate the intended ownership model.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM tasks t
    JOIN github_accounts g ON g.id = t.github_account_id
    WHERE t.user_id <> g.user_id
  ) THEN
    RAISE EXCEPTION 'Migration 013 blocked: task references a GitHub account owned by another user';
  END IF;

  IF EXISTS (
    SELECT 1 FROM task_approvals a
    LEFT JOIN tasks t ON t.id = a.task_id AND t.user_id = a.user_id
    LEFT JOIN github_accounts g ON g.id = a.github_account_id AND g.user_id = a.user_id
    WHERE t.id IS NULL OR g.id IS NULL
  ) THEN
    RAISE EXCEPTION 'Migration 013 blocked: task approval ownership is inconsistent';
  END IF;

  IF EXISTS (
    SELECT 1 FROM task_execution_runs r
    JOIN github_accounts g ON g.id = r.github_account_id
    WHERE r.user_id <> g.user_id
  ) THEN
    RAISE EXCEPTION 'Migration 013 blocked: execution run references a GitHub account owned by another user';
  END IF;
END $$;

ALTER TABLE github_accounts
  ADD CONSTRAINT github_accounts_id_user_id_unique UNIQUE (id, user_id);

ALTER TABLE tasks
  ADD CONSTRAINT tasks_github_account_owner_fk
  FOREIGN KEY (github_account_id, user_id)
  REFERENCES github_accounts (id, user_id)
  ON DELETE RESTRICT;

ALTER TABLE task_approvals
  ADD CONSTRAINT task_approvals_task_owner_fk
  FOREIGN KEY (task_id, user_id)
  REFERENCES tasks (id, user_id)
  ON DELETE CASCADE,
  ADD CONSTRAINT task_approvals_github_account_owner_fk
  FOREIGN KEY (github_account_id, user_id)
  REFERENCES github_accounts (id, user_id)
  ON DELETE RESTRICT;

ALTER TABLE task_execution_runs
  ADD CONSTRAINT task_execution_runs_github_account_owner_fk
  FOREIGN KEY (github_account_id, user_id)
  REFERENCES github_accounts (id, user_id)
  ON DELETE RESTRICT;

CREATE INDEX task_approvals_user_task_idx ON task_approvals(user_id, task_id);
CREATE INDEX tasks_github_account_owner_idx ON tasks(github_account_id, user_id);
CREATE INDEX task_execution_runs_github_account_owner_idx ON task_execution_runs(github_account_id, user_id);
