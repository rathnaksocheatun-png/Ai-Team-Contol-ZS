import test from "node:test";
import assert from "node:assert/strict";
import { listSupportedProviders, createProviderProfile, updateProviderStatus, toPublicProviderProfile, selectProviderProfile, createGenerationRequest, AIProviderAdapter } from "./ai-provider-domain.mjs";
function makeProfile(overrides = {}) {
  return createProviderProfile({ id: "profile-1", providerId: "openai", model: "model-placeholder", secretRef: "vault://user-1/provider-1", ...overrides });
}
test("lists four provider families without credentials", () => {
  assert.deepEqual(listSupportedProviders().map(x => x.id), ["openai", "anthropic", "google", "deepseek", "xai"]);
  assert.ok(listSupportedProviders().every(x => x.status === "not_configured"));
});
test("Grok is listed but remains unconfigured by default", () => {
  assert.deepEqual(listSupportedProviders().find(x => x.id === "xai"), { id: "xai", label: "Grok (xAI)", status: "not_configured" });
});
test("rejects unknown providers and missing secret references", () => {
  assert.throws(() => makeProfile({ providerId: "unknown" }), /Unsupported/);
  assert.throws(() => makeProfile({ secretRef: "" }), /secretRef/);
});
test("profile is not selectable until verified and enabled", () => {
  const p = makeProfile();
  assert.equal(p.status, "configured_unverified");
  assert.throws(() => selectProviderProfile([p], p.id), /not enabled and verified/);
  const ready = updateProviderStatus(p, "ready");
  assert.equal(selectProviderProfile([ready], ready.id).id, ready.id);
  assert.throws(() => selectProviderProfile([{ ...ready, enabled: false }], ready.id), /not enabled/);
});
test("public profile omits secret references", () => {
  const visible = toPublicProviderProfile(makeProfile());
  assert.equal("secretRef" in visible, false);
  assert.equal(JSON.stringify(visible).includes("vault://"), false);
});
test("request limits are bounded", () => {
  assert.deepEqual(createGenerationRequest({ prompt: "Review this" }), { prompt: "Review this", maxOutputTokens: 2048, timeoutMs: 60000 });
  assert.throws(() => createGenerationRequest({ prompt: "x", maxOutputTokens: 99999 }), /maxOutputTokens/);
  assert.throws(() => createGenerationRequest({ prompt: "x", timeoutMs: 1 }), /timeoutMs/);
});
test("base adapter fails closed until implemented", async () => {
  await assert.rejects(() => new AIProviderAdapter().generate({}, {}), /not implemented/);
});
