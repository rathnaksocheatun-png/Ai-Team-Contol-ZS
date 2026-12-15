-- Phase 132: distinguish the failed provider attempt from the prior safe checkpoint.
-- Proposal only. Apply only to disposable CI PostgreSQL until explicitly reviewed.
ALTER TABLE task_execution_stages
  ADD CONSTRAINT task_execution_stages_run_owner_stage_unique
  UNIQUE (execution_run_id, user_id, stage_id);

ALTER TABLE task_provider_failover_outbox
  ADD COLUMN failed_stage_id TEXT;

ALTER TABLE task_provider_failover_outbox
  ADD CONSTRAINT task_provider_failover_outbox_failed_stage_scope_fk
  FOREIGN KEY (execution_run_id, user_id, failed_stage_id)
  REFERENCES task_execution_stages(execution_run_id, user_id, stage_id)
  ON DELETE CASCADE;

ALTER TABLE task_provider_failover_outbox
  ADD CONSTRAINT task_provider_failover_outbox_failed_stage_id_check
  CHECK (failed_stage_id IS NULL OR length(failed_stage_id) BETWEEN 1 AND 128);
