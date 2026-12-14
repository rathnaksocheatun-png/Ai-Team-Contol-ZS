-- Phase 8 metadata only. Never store raw API credentials in this table.
CREATE TABLE provider_profiles (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  provider_id TEXT NOT NULL CHECK (provider_id IN ('openai','anthropic','google','deepseek')),
  model_id TEXT NOT NULL,
  secret_ref TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('configured_unverified','ready','disabled','error')),
  enabled BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX provider_profiles_user_idx ON provider_profiles(user_id, created_at DESC);
-- secret_ref is opaque metadata only; enforce user ownership in every query.
