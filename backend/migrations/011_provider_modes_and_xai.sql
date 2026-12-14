-- Phase 37: add Grok support and explicit per-profile billing mode.
-- Existing profiles remain "unknown" until their owner explicitly classifies them.
ALTER TABLE provider_profiles
  ADD COLUMN billing_mode TEXT NOT NULL DEFAULT 'unknown'
  CHECK (billing_mode IN ('unknown','free_tier','paid'));

ALTER TABLE provider_profiles
  DROP CONSTRAINT IF EXISTS provider_profiles_provider_id_check;
ALTER TABLE provider_profiles
  ADD CONSTRAINT provider_profiles_provider_id_check
  CHECK (provider_id IN ('openai','anthropic','google','deepseek','xai'));

ALTER TABLE encrypted_provider_secrets
  DROP CONSTRAINT IF EXISTS encrypted_provider_secrets_provider_id_check;
ALTER TABLE encrypted_provider_secrets
  ADD CONSTRAINT encrypted_provider_secrets_provider_id_check
  CHECK (provider_id IN ('openai','anthropic','google','deepseek','xai'));
