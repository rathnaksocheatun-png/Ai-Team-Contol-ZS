-- Phase 66: durable, owner-scoped provider limit observations.
-- Status metadata only; never credentials, prompts, or raw provider bodies.
ALTER TABLE provider_profiles ADD CONSTRAINT provider_profiles_id_user_id_unique UNIQUE (id, user_id);

CREATE TABLE provider_limit_states (
  profile_id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  provider_id TEXT NOT NULL CHECK (provider_id IN ('openai','anthropic','google','deepseek','xai')),
  status TEXT NOT NULL CHECK (status IN ('available','paused_rate_limit','paused_quota','billing_error','authentication_error','provider_unavailable','unknown')),
  source TEXT NOT NULL CHECK (source IN ('successful_request','provider_response','observed_failure','non_retryable_error','unknown_observation','trusted_recovery_signal')),
  observed_at TIMESTAMPTZ NOT NULL,
  retry_at TIMESTAMPTZ,
  last_error_category TEXT CHECK (last_error_category IS NULL OR last_error_category IN ('rate_limited','quota_exceeded','billing_error','authentication','request_rejected','provider_unavailable','network','timeout','other')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (profile_id, user_id) REFERENCES provider_profiles (id, user_id) ON DELETE CASCADE
);
CREATE INDEX provider_limit_states_user_status_idx ON provider_limit_states(user_id, status, observed_at DESC);

CREATE TABLE provider_limit_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  profile_id UUID NOT NULL,
  provider_id TEXT NOT NULL CHECK (provider_id IN ('openai','anthropic','google','deepseek','xai')),
  status TEXT NOT NULL CHECK (status IN ('available','paused_rate_limit','paused_quota','billing_error','authentication_error','provider_unavailable','unknown')),
  source TEXT NOT NULL CHECK (source IN ('successful_request','provider_response','observed_failure','non_retryable_error','unknown_observation','trusted_recovery_signal')),
  error_category TEXT CHECK (error_category IS NULL OR error_category IN ('rate_limited','quota_exceeded','billing_error','authentication','request_rejected','provider_unavailable','network','timeout','other')),
  retry_at TIMESTAMPTZ,
  correlation_id TEXT CHECK (correlation_id IS NULL OR length(correlation_id) BETWEEN 1 AND 128),
  attempt_number INTEGER NOT NULL DEFAULT 1 CHECK (attempt_number BETWEEN 1 AND 20),
  observed_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (profile_id, user_id) REFERENCES provider_profiles (id, user_id) ON DELETE CASCADE
);
CREATE INDEX provider_limit_events_user_created_idx ON provider_limit_events(user_id, created_at DESC);
CREATE INDEX provider_limit_events_profile_created_idx ON provider_limit_events(profile_id, created_at DESC);