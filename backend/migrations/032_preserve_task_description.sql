-- Phase 160: preserve the exact user task description that the approved plan was generated from.
ALTER TABLE tasks
  ADD COLUMN task_description TEXT NOT NULL DEFAULT ''
  CHECK (length(task_description) <= 6000);
