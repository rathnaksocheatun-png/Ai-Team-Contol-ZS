-- Phase 295: bind every new explicit GitHub approval flow to its owner-scoped Build task.
-- Nullable columns preserve compatibility with any historical, already-created records;
-- the only active confirmation store requires task_id for all new challenges and grants.
ALTER TABLE github_write_approvals
  ADD COLUMN task_id UUID,
  ADD CONSTRAINT github_write_approvals_task_owner_fk
    FOREIGN KEY (task_id,user_id) REFERENCES tasks(id,user_id) ON DELETE CASCADE;
CREATE UNIQUE INDEX github_write_approvals_task_unique
  ON github_write_approvals(task_id) WHERE task_id IS NOT NULL AND status = 'approved';

ALTER TABLE github_write_approval_confirmation_challenges
  ADD COLUMN task_id UUID,
  ADD CONSTRAINT github_write_approval_challenges_task_owner_fk
    FOREIGN KEY (task_id,user_id) REFERENCES tasks(id,user_id) ON DELETE CASCADE;
CREATE INDEX github_write_approval_challenges_task_idx
  ON github_write_approval_confirmation_challenges(task_id)
  WHERE task_id IS NOT NULL;
