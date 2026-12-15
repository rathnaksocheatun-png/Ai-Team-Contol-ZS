-- Phase 99 durable private Office-file quarantine metadata.
CREATE TABLE office_quarantined_files (
 file_id TEXT PRIMARY KEY CHECK(file_id ~ '^[A-Za-z0-9_-]{1,128}$'),
 owner_user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
 source_id TEXT NOT NULL CHECK(source_id ~ '^[A-Za-z0-9_-]{1,128}$'),
 source_type TEXT NOT NULL CHECK(source_type IN ('pdf','docx','pptx')),
 byte_length BIGINT NOT NULL CHECK(byte_length BETWEEN 16 AND 52428800),
 sha256 TEXT NOT NULL CHECK(sha256 ~ '^sha256:[a-f0-9]{64}$'),
 status TEXT NOT NULL DEFAULT 'quarantined' CHECK(status IN ('quarantined','preflight_passed_quarantined','rejected','expired','deleted')),
 storage_status TEXT NOT NULL DEFAULT 'reserved' CHECK(storage_status IN ('reserved','stored_private_encrypted','write_failed','delete_requested','deleted','reconciliation_required')),
 storage_key TEXT CHECK(storage_key IS NULL OR storage_key ~ '^[A-Za-z0-9_-]{1,128}$'),
 storage_key_version TEXT CHECK(storage_key_version IS NULL OR storage_key_version ~ '^[A-Za-z0-9_-]{1,64}$'),
 storage_algorithm TEXT CHECK(storage_algorithm IS NULL OR storage_algorithm ~ '^[A-Za-z0-9_-]{1,64}$'),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 expires_at TIMESTAMPTZ NOT NULL,
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 safe_error_code TEXT CHECK(safe_error_code IS NULL OR safe_error_code ~ '^[A-Za-z0-9_-]{1,128}$'),
 UNIQUE(owner_user_id,file_id),
 CHECK(expires_at > created_at),
 CHECK((storage_status='stored_private_encrypted' AND storage_key IS NOT NULL AND storage_key_version IS NOT NULL AND storage_algorithm IS NOT NULL) OR storage_status <> 'stored_private_encrypted')
);
CREATE INDEX office_quarantined_files_owner_created_idx ON office_quarantined_files(owner_user_id,created_at DESC);
CREATE INDEX office_quarantined_files_expiry_idx ON office_quarantined_files(expires_at) WHERE status IN ('quarantined','preflight_passed_quarantined');
CREATE INDEX office_quarantined_files_reconcile_idx ON office_quarantined_files(storage_status,updated_at) WHERE storage_status IN ('reserved','write_failed','delete_requested','reconciliation_required');
CREATE TABLE office_quarantined_file_events (
 id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 file_id TEXT NOT NULL REFERENCES office_quarantined_files(file_id) ON DELETE RESTRICT,
 actor_user_id UUID REFERENCES app_users(id) ON DELETE SET NULL,
 event_type TEXT NOT NULL CHECK(event_type IN ('reserved','stored','storage_failed','delete_requested','deleted','expired','reconciliation_required')),
 from_status TEXT,
 to_status TEXT NOT NULL,
 safe_metadata JSONB NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(safe_metadata)='object' AND pg_column_size(safe_metadata)<=4096),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX office_quarantined_file_events_file_created_idx ON office_quarantined_file_events(file_id,created_at DESC);
