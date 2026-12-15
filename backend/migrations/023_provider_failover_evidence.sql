-- Phase 129: persist adapter-verified failure evidence alongside the transactional outbox.
-- Apply only after migrations 020, 021, and 022 in a disposable PostgreSQL database.
ALTER TABLE task_provider_failover_outbox
  ADD COLUMN evidence_id UUID,
  ADD COLUMN evidence_provider_id TEXT,
  ADD COLUMN evidence_profile_id UUID,
  ADD COLUMN evidence_billing_mode TEXT,
  ADD COLUMN evidence_category TEXT,
  ADD COLUMN evidence_http_status INTEGER,
  ADD COLUMN evidence_observed_at TIMESTAMPTZ;

ALTER TABLE task_provider_failover_outbox
  ADD CONSTRAINT task_provider_failover_outbox_evidence_required CHECK (
    ((evidence_id IS NULL AND evidence_provider_id IS NULL AND evidence_profile_id IS NULL
      AND evidence_billing_mode IS NULL AND evidence_category IS NULL
      AND evidence_http_status IS NULL AND evidence_observed_at IS NULL)
     OR
     (evidence_id IS NOT NULL AND evidence_provider_id IN ('openai','anthropic','google','deepseek','xai')
      AND evidence_profile_id IS NOT NULL AND evidence_billing_mode IN ('free_tier','paid')
      AND evidence_category = reason_code AND evidence_http_status BETWEEN 400 AND 599
      AND evidence_observed_at IS NOT NULL))
  ),
  ADD CONSTRAINT task_provider_failover_outbox_evidence_profile_fk
    FOREIGN KEY (evidence_profile_id, user_id)
    REFERENCES provider_profiles(id, user_id) ON DELETE RESTRICT;
