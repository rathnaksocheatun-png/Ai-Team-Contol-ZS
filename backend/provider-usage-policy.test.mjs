import test from "node:test";
import assert from "node:assert/strict";
import { selectProviderForMode, listManualProviderAlternatives, createManualSwitchNotice } from "./provider-usage-policy.mjs";

const profiles = [
  { id: "free-a", providerId: "google", model: "gemini-free", billingMode: "free_tier", status: "ready", enabled: true },
  { id: "free-b", providerId: "xai", model: "grok-free", billingMode: "free_tier", status: "ready", enabled: true },
  { id: "paid-a", providerId: "openai", model: "gpt-paid", billingMode: "paid", status: "ready", enabled: true },
  { id: "off", providerId: "deepseek", model: "off", billingMode: "free_tier", status: "disabled", enabled: false }
];

test("free and paid modes select only profiles explicitly marked for that billing mode", () => {
  assert.equal(selectProviderForMode({ mode: "free", profileId: "free-a", profiles }).id, "free-a");
  assert.equal(selectProviderForMode({ mode: "paid", profileId: "paid-a", profiles }).id, "paid-a");
  assert.throws(() => selectProviderForMode({ mode: "free", profileId: "paid-a", profiles }), /billing_mode_mismatch/);
  assert.throws(() => selectProviderForMode({ mode: "paid", profileId: "free-a", profiles }), /billing_mode_mismatch/);
});

test("profiles with unknown billing mode cannot be used in either mode", () => {
  assert.throws(() => selectProviderForMode({ mode: "free", profileId: "missing", profiles }), /profile_not_found/);
  assert.throws(() => selectProviderForMode({ mode: "other", profileId: "free-a", profiles }), /Usage mode/);
});

test("manual alternatives include only ready providers of the same mode", () => {
  assert.deepEqual(listManualProviderAlternatives({ mode: "free", profiles, failedProfileId: "free-a" }), [
    { profileId: "free-b", providerId: "xai", model: "grok-free", billingMode: "free_tier" }
  ]);
  assert.deepEqual(listManualProviderAlternatives({ mode: "paid", profiles, failedProfileId: "paid-a" }), []);
});

test("limit notice requests a user decision and never auto-falls back", () => {
  const notice = createManualSwitchNotice({ error: { category: "rate_limited" }, mode: "free", profiles, failedProfileId: "free-a" });
  assert.equal(notice.error, "provider_limit_reached");
  assert.equal(notice.manualSelectionRequired, true);
  assert.equal(notice.automaticFallback, false);
  assert.equal(notice.alternatives[0].profileId, "free-b");
  assert.equal(createManualSwitchNotice({ error: { category: "network" }, mode: "free", profiles, failedProfileId: "free-a" }), null);
});


test("automatic failover chooses only a ready provider in the same billing mode", async () => {
  const { selectAutomaticFailoverProfile, isTemporaryProviderLimit } = await import("./provider-usage-policy.mjs");
  assert.equal(isTemporaryProviderLimit({ category: "rate_limited" }), true);
  assert.equal(isTemporaryProviderLimit({ category: "quota_exceeded" }), true);
  for (const category of ["authentication", "billing_error", "request_rejected", "provider_unavailable", "network"]) {
    assert.equal(isTemporaryProviderLimit({ category }), false);
  }
  assert.deepEqual(
    selectAutomaticFailoverProfile({ mode: "free", profiles, failedProfileId: "free-a" }),
    { profileId: "free-b", providerId: "xai", model: "grok-free", billingMode: "free_tier" }
  );
  assert.equal(selectAutomaticFailoverProfile({ mode: "paid", profiles, failedProfileId: "paid-a" }), null);
});

test("automatic failover excludes same provider and providers already assigned to other roles", async () => {
  const { selectAutomaticFailoverProfile } = await import("./provider-usage-policy.mjs");
  const expanded = [
    ...profiles,
    { id: "free-a2", providerId: "google", model: "gemini-alt", billingMode: "free_tier", status: "ready", enabled: true },
    { id: "free-c", providerId: "deepseek", model: "deepseek-free", billingMode: "free_tier", status: "ready", enabled: true }
  ];
  assert.deepEqual(
    selectAutomaticFailoverProfile({
      mode: "free", profiles: expanded, failedProfileId: "free-a", excludedProviderIds: ["xai"]
    }),
    { profileId: "free-c", providerId: "deepseek", model: "deepseek-free", billingMode: "free_tier" }
  );
});

test("automatic failover rejects unknown mode and missing failed profile", async () => {
  const { selectAutomaticFailoverProfile } = await import("./provider-usage-policy.mjs");
  assert.throws(() => selectAutomaticFailoverProfile({ mode: "unknown", profiles, failedProfileId: "free-a" }), /Usage mode/);
  assert.throws(() => selectAutomaticFailoverProfile({ mode: "free", profiles, failedProfileId: "missing" }), /profile_not_found/);
});


test("authentication, billing and upstream failures never produce a provider-limit fallback notice", () => {
  for (const category of ["authentication", "billing_error", "request_rejected", "provider_unavailable", "network"]) {
    assert.equal(
      createManualSwitchNotice({ error: { category }, mode: "free", profiles, failedProfileId: "free-a" }),
      null
    );
  }
});
