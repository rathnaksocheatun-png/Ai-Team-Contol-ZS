-- Phase 130: bind failover outbox records to the exact task approval and immutable plan digest.
-- Apply after migrations 020–023 in a disposable PostgreSQL database only.
ALTER TABLE task_provider_failover_outbox
  ADD COLUMN approval_id UUID,
  ADD COLUMN approved_plan_sha256 CHAR(64);

ALTER TABLE task_provider_failover_outbox
  ADD CONSTRAINT task_provider_failover_outbox_approval_pair CHECK (
    (approval_id IS NULL AND approved_plan_sha256 IS NULL)
    OR
    (approval_id IS NOT NULL AND approved_plan_sha256 ~ '^[a-f0-9]{64}$')
  ),
  ADD CONSTRAINT task_provider_failover_outbox_approval_fk
    FOREIGN KEY (approval_id) REFERENCES task_approvals(id) ON DELETE RESTRICT;
