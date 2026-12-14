-- Phase 47: align profile references with durable encrypted-secret identifiers.
-- Abort before any schema change if existing references are malformed, missing,
-- or point to a secret owned by a different user/provider. No data is rewritten.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM provider_profiles
    WHERE secret_ref !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  ) THEN
    RAISE EXCEPTION 'Migration 014 blocked: provider_profiles contains a non-UUID secret_ref.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM provider_profiles p
    LEFT JOIN encrypted_provider_secrets s ON s.secret_ref = p.secret_ref::uuid
    WHERE s.secret_ref IS NULL
       OR s.user_id <> p.user_id
       OR s.provider_id <> p.provider_id
  ) THEN
    RAISE EXCEPTION 'Migration 014 blocked: provider profile secret references are missing or owner/provider mismatched.';
  END IF;
END $$;

ALTER TABLE provider_profiles
  ALTER COLUMN secret_ref TYPE UUID USING secret_ref::uuid;

ALTER TABLE encrypted_provider_secrets
  ADD CONSTRAINT encrypted_provider_secrets_secret_owner_provider_unique
  UNIQUE (secret_ref, user_id, provider_id);

ALTER TABLE provider_profiles
  ADD CONSTRAINT provider_profiles_secret_owner_provider_fk
  FOREIGN KEY (secret_ref, user_id, provider_id)
  REFERENCES encrypted_provider_secrets (secret_ref, user_id, provider_id)
  ON DELETE CASCADE;
