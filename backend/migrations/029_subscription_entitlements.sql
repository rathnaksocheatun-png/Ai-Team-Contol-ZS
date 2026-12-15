-- Phase 142: owner-scoped subscription checkout intents, verified payment event idempotency, and feature entitlements.
-- This schema does not connect a payment provider or accept client-supplied payment proof.
CREATE TABLE subscription_checkout_intents (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider ~ '^[a-z0-9_-]{2,64}$'),
  plan_id TEXT NOT NULL CHECK (plan_id IN ('weekly_7d','monthly_1m','quarterly_3m')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor IN (49,99,249)),
  currency CHAR(3) NOT NULL CHECK (currency = 'USD'),
  provider_checkout_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('pending','paid','refunded','chargeback','cancelled','expired')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  paid_at TIMESTAMPTZ,
  closed_at TIMESTAMPTZ,
  CHECK (expires_at > created_at),
  CHECK (provider_checkout_id IS NULL OR length(provider_checkout_id) BETWEEN 1 AND 255),
  UNIQUE (provider, provider_checkout_id)
);
CREATE INDEX subscription_checkout_user_created_idx ON subscription_checkout_intents(user_id, created_at DESC);
CREATE INDEX subscription_checkout_pending_expiry_idx ON subscription_checkout_intents(expires_at) WHERE status='pending';

CREATE TABLE subscription_payment_events (
  provider TEXT NOT NULL CHECK (provider ~ '^[a-z0-9_-]{2,64}$'),
  provider_event_id TEXT NOT NULL CHECK (length(provider_event_id) BETWEEN 1 AND 255),
  event_type TEXT NOT NULL CHECK (event_type IN ('payment.succeeded','payment.refunded','payment.chargeback')),
  checkout_intent_id UUID NOT NULL REFERENCES subscription_checkout_intents(id) ON DELETE RESTRICT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, provider_event_id)
);
CREATE INDEX subscription_payment_events_intent_idx ON subscription_payment_events(checkout_intent_id, received_at DESC);

CREATE TABLE user_feature_entitlements (
  user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  feature_key TEXT NOT NULL CHECK (feature_key IN ('build','design_slide')),
  status TEXT NOT NULL CHECK (status IN ('active','revoked')),
  starts_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  source_checkout_intent_id UUID NOT NULL REFERENCES subscription_checkout_intents(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, feature_key),
  CHECK (expires_at > starts_at)
);
CREATE INDEX user_feature_entitlements_active_idx ON user_feature_entitlements(user_id, feature_key, expires_at) WHERE status='active';

-- A verified full refund or chargeback conservatively suspends paid feature access for that user.
-- Admin review is required before access is restored; never infer a successful payment from browser state.