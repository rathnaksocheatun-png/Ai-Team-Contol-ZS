-- Phase 136: isolated Admin and per-user Train AI records.
-- Proposal only. Apply only after reviewing the DB role and RLS transaction setup.
-- File bytes belong in private quarantine/object storage, never in this JSON metadata table.

CREATE TABLE admin_private_training_submissions (
  id UUID PRIMARY KEY,
  admin_user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  instructions TEXT NOT NULL DEFAULT '' CHECK (length(instructions) <= 5000),
  asset_manifest JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(asset_manifest) = 'array'),
  status TEXT NOT NULL DEFAULT 'pending_quarantine'
    CHECK (status IN ('pending_quarantine','security_review','approved','rejected','archived')),
  visibility TEXT NOT NULL DEFAULT 'admin_only' CHECK (visibility = 'admin_only'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (jsonb_array_length(asset_manifest) <= 100)
);

CREATE INDEX admin_private_training_owner_created_idx
  ON admin_private_training_submissions(admin_user_id, created_at DESC);

ALTER TABLE admin_private_training_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_private_training_submissions FORCE ROW LEVEL SECURITY;
CREATE POLICY admin_private_training_owner_only
  ON admin_private_training_submissions
  FOR ALL
  USING (
    admin_user_id = NULLIF(current_setting('app.authenticated_user_id', true), '')::uuid
    AND admin_user_id = NULLIF(current_setting('app.admin_user_id', true), '')::uuid
  )
  WITH CHECK (
    admin_user_id = NULLIF(current_setting('app.authenticated_user_id', true), '')::uuid
    AND admin_user_id = NULLIF(current_setting('app.admin_user_id', true), '')::uuid
  );

CREATE TABLE personal_ai_training_submissions (
  id UUID PRIMARY KEY,
  owner_user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN (
    'design_ux_ui','website_app_bot','programming_code','writing_content',
    'business_workflow','image_video_reference','custom'
  )),
  training_mode TEXT NOT NULL CHECK (training_mode IN (
    'follow_example','similar_to_example','learn_preferences','custom_instructions'
  )),
  instructions TEXT NOT NULL DEFAULT '' CHECK (length(instructions) <= 5000),
  asset_manifest JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(asset_manifest) = 'array'),
  status TEXT NOT NULL DEFAULT 'pending_quarantine'
    CHECK (status IN ('pending_quarantine','security_review','ready','rejected','archived')),
  visibility TEXT NOT NULL DEFAULT 'owner_only' CHECK (visibility = 'owner_only'),
  sharing_enabled BOOLEAN NOT NULL DEFAULT FALSE CHECK (sharing_enabled = FALSE),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (jsonb_array_length(asset_manifest) <= 50),
  UNIQUE (id, owner_user_id)
);

CREATE INDEX personal_ai_training_owner_created_idx
  ON personal_ai_training_submissions(owner_user_id, created_at DESC);

ALTER TABLE personal_ai_training_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE personal_ai_training_submissions FORCE ROW LEVEL SECURITY;
CREATE POLICY personal_ai_training_owner_only
  ON personal_ai_training_submissions
  FOR ALL
  USING (owner_user_id = NULLIF(current_setting('app.authenticated_user_id', true), '')::uuid)
  WITH CHECK (owner_user_id = NULLIF(current_setting('app.authenticated_user_id', true), '')::uuid);

-- Owner identity and privacy classification cannot be reassigned after insertion.
CREATE FUNCTION enforce_private_training_identity() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' AND (
    NEW.id IS DISTINCT FROM OLD.id OR
    NEW.admin_user_id IS DISTINCT FROM OLD.admin_user_id OR
    NEW.visibility IS DISTINCT FROM OLD.visibility
  ) THEN
    RAISE EXCEPTION 'Admin private training identity and visibility are immutable';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER admin_private_training_identity_guard
BEFORE UPDATE ON admin_private_training_submissions
FOR EACH ROW EXECUTE FUNCTION enforce_private_training_identity();

CREATE FUNCTION enforce_personal_training_identity() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' AND (
    NEW.id IS DISTINCT FROM OLD.id OR
    NEW.owner_user_id IS DISTINCT FROM OLD.owner_user_id OR
    NEW.visibility IS DISTINCT FROM OLD.visibility OR
    NEW.sharing_enabled IS DISTINCT FROM OLD.sharing_enabled
  ) THEN
    RAISE EXCEPTION 'Personal training owner and privacy settings are immutable';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER personal_ai_training_identity_guard
BEFORE UPDATE ON personal_ai_training_submissions
FOR EACH ROW EXECUTE FUNCTION enforce_personal_training_identity();

-- Every API transaction must SET LOCAL app.authenticated_user_id from verified
-- request.auth.userId before querying. The Admin-only API must additionally set
-- app.admin_user_id from the server's single-admin authorization result.
-- Never trust a body/header/query owner ID. Members cannot satisfy the Admin policy.
-- Admin-only AI materials have no member-facing media manifest or gallery endpoint.
