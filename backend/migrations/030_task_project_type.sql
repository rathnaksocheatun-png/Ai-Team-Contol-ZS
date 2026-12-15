-- Phase 143: persist the Build project type as a validated task attribute.
ALTER TABLE tasks
  ADD COLUMN project_type TEXT NOT NULL DEFAULT 'website'
  CHECK (project_type IN ('website','app','mini_app','bot'));
CREATE INDEX tasks_user_project_type_created_idx ON tasks(user_id, project_type, created_at DESC);
