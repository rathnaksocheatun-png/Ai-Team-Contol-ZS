import test from "node:test";
import assert from "node:assert/strict";
import {
  transitionProviderLimitState, canAttemptProviderRecovery,
  recoverProviderLimitState, isAutomaticFailoverEligible
} from "./provider-limit-state-engine.mjs";

const now = "2026-12-15T00:00:00.000Z";

test("rate limit pauses provider and bounds Retry-After", () => {
  const state = transitionProviderLimitState({
    observation: { providerId: "openai", category: "rate_limited", retryAfterMs: 5000 },
    now
  });
  assert.equal(state.status, "paused_rate_limit");
  assert.equal(state.retryAt, "2026-12-15T00:00:05.000Z");
  assert.equal(state.source, "provider_response");
});

test("invalid Retry-After does not invent a retry time", () => {
  const state = transitionProviderLimitState({
    observation: { providerId: "openai", category: "rate_limited", retryAfterMs: -1 },
    now
  });
  assert.equal(state.retryAt, null);
});

test("quota exhaustion has no guessed reset time", () => {
  const state = transitionProviderLimitState({
    observation: { providerId: "google", category: "quota_exceeded" }, now
  });
  assert.equal(state.status, "paused_quota");
  assert.equal(state.retryAt, null);
});

test("billing and authentication errors are distinct and never eligible for failover", () => {
  for (const [category, expected] of [
    ["billing_error", "billing_error"],
    ["authentication", "authentication_error"],
    ["request_rejected", "unknown"]
  ]) {
    const state = transitionProviderLimitState({
      observation: { providerId: "anthropic", category }, now
    });
    assert.equal(state.status, expected);
    assert.equal(isAutomaticFailoverEligible(category), false);
  }
});

test("only positively classified rate limits and quota exhaustion permit fallback", () => {
  assert.equal(isAutomaticFailoverEligible("rate_limited"), true);
  assert.equal(isAutomaticFailoverEligible("quota_exceeded"), true);
  assert.equal(isAutomaticFailoverEligible("provider_unavailable"), false);
  assert.equal(isAutomaticFailoverEligible("network"), false);
});

test("retry eligibility does not itself claim recovery", () => {
  const state = transitionProviderLimitState({
    observation: { providerId: "openai", category: "rate_limited", retryAfterMs: 5000 }, now
  });
  assert.equal(canAttemptProviderRecovery(state, "2026-12-15T00:00:04.000Z"), false);
  assert.equal(canAttemptProviderRecovery(state, "2026-12-15T00:00:05.000Z"), true);
  assert.equal(state.status, "paused_rate_limit");
});

test("recovery requires a successful request or trusted recovery signal", () => {
  const current = { providerId: "openai", status: "paused_quota" };
  assert.throws(() => recoverProviderLimitState({ current, providerId: "openai", signal: "timer_elapsed", now }), /trusted recovery/);
  const recovered = recoverProviderLimitState({
    current, providerId: "openai", signal: "successful_request", now
  });
  assert.equal(recovered.status, "available");
  assert.equal(recovered.retryAt, null);
});

test("unknown errors preserve a safe status without exposing provider details", () => {
  const state = transitionProviderLimitState({
    current: { status: "paused_quota", retryAt: null },
    observation: { providerId: "deepseek", category: "some_private_provider_code" }, now
  });
  assert.equal(state.status, "paused_quota");
  assert.equal(state.lastErrorCategory, "some_private_provider_code");
  assert.equal(JSON.stringify(state).includes("credential"), false);
});
