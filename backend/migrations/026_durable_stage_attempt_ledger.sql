-- Phase 133: durable provider execution attempts, distinct from logical stages.
-- Proposal only; CI rehearses this on disposable PostgreSQL 16.
CREATE TABLE task_execution_stage_attempts (
  id UUID PRIMARY KEY,
  execution_run_id UUID NOT NULL,
  user_id UUID NOT NULL,
  stage_id TEXT NOT NULL CHECK (length(stage_id) BETWEEN 1 AND 128),
  attempt_number INTEGER NOT NULL CHECK (attempt_number BETWEEN 1 AND 5),
  role TEXT NOT NULL CHECK (role IN ('planner','developer','reviewer','coordinator')),
  provider_profile_id UUID NOT NULL,
  billing_mode TEXT NOT NULL CHECK (billing_mode IN ('free_tier','paid')),
  attempt_kind TEXT NOT NULL CHECK (attempt_kind IN ('initial','provider_failover','lease_reclaim')),
  retry_of_attempt_id UUID,
  idempotency_key TEXT NOT NULL CHECK (length(idempotency_key) BETWEEN 16 AND 128),
  status TEXT NOT NULL CHECK (status IN ('running','succeeded','failed','abandoned','cancelled')),
  worker_id TEXT,
  lease_token UUID,
  lease_expires_at TIMESTAMPTZ,
  failure_category TEXT CHECK (failure_category IN ('rate_limited','quota_exceeded','provider_error','worker_lease_expired')),
  failure_evidence_id UUID,
  result_ref TEXT,
  output_digest CHAR(64),
  checkpoint_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (execution_run_id,user_id,stage_id,attempt_number),
  UNIQUE (user_id,idempotency_key),
  UNIQUE (id,execution_run_id,user_id,stage_id),
  UNIQUE (checkpoint_id),
  FOREIGN KEY (execution_run_id,user_id,stage_id)
    REFERENCES task_execution_stages(execution_run_id,user_id,stage_id) ON DELETE CASCADE,
  FOREIGN KEY (provider_profile_id,user_id)
    REFERENCES provider_profiles(id,user_id) ON DELETE RESTRICT,
  FOREIGN KEY (retry_of_attempt_id,execution_run_id,user_id,stage_id)
    REFERENCES task_execution_stage_attempts(id,execution_run_id,user_id,stage_id) ON DELETE RESTRICT,
  CHECK (
    (attempt_number=1 AND retry_of_attempt_id IS NULL AND attempt_kind='initial')
    OR
    (attempt_number>1 AND retry_of_attempt_id IS NOT NULL AND attempt_kind IN ('provider_failover','lease_reclaim'))
  ),
  CHECK (
    (status='running' AND worker_id IS NOT NULL AND lease_token IS NOT NULL
      AND lease_expires_at IS NOT NULL AND finished_at IS NULL)
    OR
    (status<>'running' AND worker_id IS NULL AND lease_token IS NULL
      AND lease_expires_at IS NULL AND finished_at IS NOT NULL)
  ),
  CHECK (
    (status='succeeded' AND result_ref IS NOT NULL AND output_digest IS NOT NULL AND checkpoint_id IS NOT NULL)
    OR
    (status<>'succeeded' AND checkpoint_id IS NULL)
  ),
  CHECK (
    (status='failed' AND failure_category IS NOT NULL)
    OR
    (status<>'failed' AND failure_category IS NULL)
  ),
  CHECK (
    failure_category NOT IN ('rate_limited','quota_exceeded')
    OR failure_evidence_id IS NOT NULL
  )
);

CREATE INDEX task_stage_attempts_run_stage_idx
  ON task_execution_stage_attempts(execution_run_id,user_id,stage_id,attempt_number DESC);
CREATE INDEX task_stage_attempts_active_lease_idx
  ON task_execution_stage_attempts(lease_expires_at)
  WHERE status='running';

ALTER TABLE task_provider_failover_outbox
  ADD COLUMN failed_attempt_id UUID;

ALTER TABLE task_provider_failover_outbox
  ADD CONSTRAINT task_provider_failover_outbox_failed_attempt_scope_fk
  FOREIGN KEY (failed_attempt_id,execution_run_id,user_id,failed_stage_id)
  REFERENCES task_execution_stage_attempts(id,execution_run_id,user_id,stage_id)
  ON DELETE RESTRICT;

CREATE FUNCTION enforce_stage_attempt_terminal_transition() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    RAISE EXCEPTION 'Execution stage attempts are retained for audit';
  END IF;
  IF OLD.status <> 'running' THEN
    RAISE EXCEPTION 'Terminal execution stage attempts are immutable';
  END IF;
  IF ROW(NEW.id,NEW.execution_run_id,NEW.user_id,NEW.stage_id,NEW.attempt_number,
         NEW.role,NEW.provider_profile_id,NEW.billing_mode,NEW.attempt_kind,
         NEW.retry_of_attempt_id,NEW.idempotency_key,NEW.created_at,NEW.started_at)
     IS DISTINCT FROM
     ROW(OLD.id,OLD.execution_run_id,OLD.user_id,OLD.stage_id,OLD.attempt_number,
         OLD.role,OLD.provider_profile_id,OLD.billing_mode,OLD.attempt_kind,
         OLD.retry_of_attempt_id,OLD.idempotency_key,OLD.created_at,OLD.started_at)
  THEN
    RAISE EXCEPTION 'Execution stage attempt identity is immutable';
  END IF;
  -- A running attempt may renew only its lease expiry (and update timestamp).
  -- Its worker, fencing token, result, failure evidence and checkpoint stay fixed.
  IF NEW.status = OLD.status THEN
    IF ROW(NEW.worker_id,NEW.lease_token,NEW.result_ref,NEW.output_digest,
           NEW.checkpoint_id,NEW.failure_category,NEW.failure_evidence_id,NEW.finished_at)
       IS DISTINCT FROM
       ROW(OLD.worker_id,OLD.lease_token,OLD.result_ref,OLD.output_digest,
           OLD.checkpoint_id,OLD.failure_category,OLD.failure_evidence_id,OLD.finished_at)
    THEN
      RAISE EXCEPTION 'A running attempt may only renew its lease expiry';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.status NOT IN ('succeeded','failed','abandoned','cancelled') OR NEW.finished_at IS NULL THEN
    RAISE EXCEPTION 'A running attempt may only make one terminal transition';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER task_execution_stage_attempt_terminal_guard
BEFORE UPDATE OR DELETE ON task_execution_stage_attempts
FOR EACH ROW EXECUTE FUNCTION enforce_stage_attempt_terminal_transition();
