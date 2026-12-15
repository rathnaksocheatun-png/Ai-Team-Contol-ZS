-- Phase 135: separate provider-family failover budget from lease recovery attempts.
-- Proposal only; CI applies this migration to disposable PostgreSQL for rehearsal.

ALTER TABLE task_execution_stages
  ADD COLUMN max_provider_failovers INTEGER NOT NULL DEFAULT 1
    CHECK (max_provider_failovers BETWEEN 0 AND 4),
  ADD COLUMN provider_failover_count INTEGER NOT NULL DEFAULT 0
    CHECK (provider_failover_count >= 0);

ALTER TABLE task_execution_stages
  ADD CONSTRAINT task_execution_stages_provider_failover_budget_check
  CHECK (provider_failover_count <= max_provider_failovers);

CREATE INDEX task_execution_stages_failover_budget_idx
  ON task_execution_stages(execution_run_id,user_id,provider_failover_count,max_provider_failovers);
