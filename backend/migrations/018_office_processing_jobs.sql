-- Phase 90: durable metadata-only Office processing queue.
-- No file bytes, prompts, credentials, or parser output are stored in these tables.
CREATE TABLE office_processing_jobs (
  id UUID PRIMARY KEY,
  owner_user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  source_id TEXT NOT NULL CHECK (source_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  job_type TEXT NOT NULL CHECK (job_type IN ('office_docx_inspect','office_pptx_inspect','office_pdf_inspect')),
  idempotency_key TEXT NOT NULL CHECK (idempotency_key ~ '^[A-Za-z0-9_-]{1,128}$'),
  request_digest TEXT NOT NULL CHECK (request_digest ~ '^sha256:[a-f0-9]{64}$'),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','leased','running','retry_wait','succeeded','failed','cancelled')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 5),
  lease_generation BIGINT NOT NULL DEFAULT 0 CHECK (lease_generation >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 5),
  available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  lease_owner TEXT CHECK (lease_owner IS NULL OR lease_owner ~ '^[A-Za-z0-9_-]{1,128}$'),
  lease_expires_at TIMESTAMPTZ,
  cancel_requested_at TIMESTAMPTZ,
  result_digest TEXT CHECK (result_digest IS NULL OR result_digest ~ '^sha256:[a-f0-9]{64}$'),
  safe_error_code TEXT CHECK (safe_error_code IS NULL OR safe_error_code ~ '^[A-Za-z0-9_-]{1,128}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (owner_user_id, idempotency_key),
  CHECK (attempt_count <= max_attempts),
  CHECK (
    (status IN ('leased','running') AND lease_owner IS NOT NULL AND lease_expires_at IS NOT NULL)
    OR
    (status NOT IN ('leased','running') AND lease_owner IS NULL AND lease_expires_at IS NULL)
  ),
  CHECK (status <> 'succeeded' OR result_digest IS NOT NULL),
  CHECK (status NOT IN ('succeeded','failed','cancelled') OR lease_owner IS NULL)
);
CREATE INDEX office_processing_jobs_claim_idx
  ON office_processing_jobs(status, available_at, created_at)
  WHERE status IN ('queued','retry_wait');
CREATE INDEX office_processing_jobs_expired_lease_idx
  ON office_processing_jobs(lease_expires_at)
  WHERE status IN ('leased','running');
CREATE INDEX office_processing_jobs_owner_created_idx
  ON office_processing_jobs(owner_user_id, created_at DESC);

CREATE TABLE office_processing_job_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  job_id UUID NOT NULL REFERENCES office_processing_jobs(id) ON DELETE RESTRICT,
  actor_user_id UUID REFERENCES app_users(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL CHECK (event_type IN (
    'queued','claimed','started','heartbeat','cancel_requested','retry_scheduled',
    'completed','failed','lease_expired','cancelled'
  )),
  from_status TEXT CHECK (from_status IS NULL OR from_status IN ('queued','leased','running','retry_wait','succeeded','failed','cancelled')),
  to_status TEXT NOT NULL CHECK (to_status IN ('queued','leased','running','retry_wait','succeeded','failed','cancelled')),
  attempt_number INTEGER NOT NULL CHECK (attempt_number BETWEEN 0 AND 5),
  lease_generation BIGINT NOT NULL CHECK (lease_generation >= 0),
  safe_metadata JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(safe_metadata) = 'object' AND pg_column_size(safe_metadata) <= 4096),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX office_processing_job_events_job_created_idx
  ON office_processing_job_events(job_id, created_at DESC);
