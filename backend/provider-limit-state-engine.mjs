const LIMIT_CATEGORIES = new Set(["rate_limited", "quota_exceeded"]);
const NON_FAILOVER_CATEGORIES = new Set(["billing_error", "authentication", "request_rejected", "cancelled"]);
const MAX_RETRY_AFTER_MS = 24 * 60 * 60 * 1000;

function validId(value, name) {
  if (typeof value !== "string" || !value.trim() || value.length > 128) {
    throw new TypeError(name + " is invalid.");
  }
  return value;
}

function safeTimestamp(value, name = "timestamp") {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new TypeError(name + " is invalid.");
  return date.toISOString();
}

function boundedRetryAt(now, retryAfterMs) {
  if (!Number.isFinite(retryAfterMs) || retryAfterMs < 0) return null;
  const delay = Math.min(retryAfterMs, MAX_RETRY_AFTER_MS);
  return new Date(new Date(now).getTime() + delay).toISOString();
}

/**
 * Pure provider health-state transition. Persistence and concurrency control
 * are deliberately supplied by the caller; this module never stores secrets.
 */
export function transitionProviderLimitState({ current = null, observation, now = new Date().toISOString() }) {
  if (!observation || typeof observation !== "object") throw new TypeError("Provider observation is required.");
  const providerId = validId(observation.providerId, "providerId");
  const observedAt = safeTimestamp(now);
  const category = observation.category;

  if (category === "success") {
    return Object.freeze({
      providerId, status: "available", source: "successful_request",
      observedAt, retryAt: null, lastErrorCategory: null
    });
  }

  if (category === "rate_limited") {
    return Object.freeze({
      providerId, status: "paused_rate_limit", source: "provider_response",
      observedAt, retryAt: boundedRetryAt(observedAt, observation.retryAfterMs),
      lastErrorCategory: category
    });
  }

  if (category === "quota_exceeded") {
    return Object.freeze({
      providerId, status: "paused_quota", source: "provider_response",
      observedAt, retryAt: null, lastErrorCategory: category
    });
  }

  if (category === "billing_error") {
    return Object.freeze({
      providerId, status: "billing_error", source: "provider_response",
      observedAt, retryAt: null, lastErrorCategory: category
    });
  }

  if (category === "authentication") {
    return Object.freeze({
      providerId, status: "authentication_error", source: "provider_response",
      observedAt, retryAt: null, lastErrorCategory: category
    });
  }

  if (category === "provider_unavailable" || category === "network" || category === "timeout") {
    return Object.freeze({
      providerId, status: "provider_unavailable", source: "observed_failure",
      observedAt, retryAt: boundedRetryAt(observedAt, observation.retryAfterMs),
      lastErrorCategory: category
    });
  }

  if (NON_FAILOVER_CATEGORIES.has(category) || category === "request_rejected") {
    return Object.freeze({
      providerId, status: "unknown", source: "non_retryable_error",
      observedAt, retryAt: null, lastErrorCategory: category
    });
  }

  return Object.freeze({
    providerId, status: current?.status ?? "unknown", source: "unknown_observation",
    observedAt, retryAt: current?.retryAt ?? null,
    lastErrorCategory: typeof category === "string" ? category.slice(0, 64) : "unknown"
  });
}

export function canAttemptProviderRecovery(state, now = new Date().toISOString()) {
  if (!state || state.status !== "paused_rate_limit" || !state.retryAt) return false;
  return new Date(now).getTime() >= new Date(state.retryAt).getTime();
}

/**
 * Recovery is only committed after a successful request or a trusted external
 * recovery signal. Reaching retryAt only makes a probe eligible; it does not
 * prove the provider has recovered.
 */
export function recoverProviderLimitState({ current, providerId, signal, now = new Date().toISOString() }) {
  validId(providerId, "providerId");
  if (!current || current.providerId !== providerId) throw new TypeError("Current provider state does not match.");
  if (!["successful_request", "trusted_recovery_signal"].includes(signal)) {
    throw new TypeError("A trusted recovery signal is required.");
  }
  return Object.freeze({
    providerId, status: "available", source: signal,
    observedAt: safeTimestamp(now), retryAt: null, lastErrorCategory: null
  });
}

export function isAutomaticFailoverEligible(category) {
  return LIMIT_CATEGORIES.has(category);
}
