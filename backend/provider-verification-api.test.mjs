import test from "node:test";
import assert from "node:assert/strict";
import { createProviderVerificationApi } from "./provider-verification-api.mjs";
const key = "fake-provider-key-123456789";
function setup() {
  const profiles = new Map([["p1", { id: "p1", providerId: "openai", model: "gpt-test", secretRef: "vault-ref", status: "configured_unverified", enabled: true }]]);
  const store = {
    async get(userId, id) { return userId === "owner" ? structuredClone(profiles.get(id) ?? null) : null; },
    async save(userId, profile) { if (userId !== "owner") throw Error("owner"); profiles.set(profile.id, structuredClone(profile)); }
  };
  const vault = { async get(args) { assert.equal(args.userId, "owner"); assert.equal(args.secretRef, "vault-ref"); return key; } };
  const catalog = {
    async verify(provider, credential, model) { assert.equal(credential, key); return { verified: model === "gpt-test", models: ["gpt-test", "gpt-other"], reason: model === "gpt-test" ? "verified" : "model_unavailable" }; },
    async listModels() { return ["gpt-test", "gpt-other"]; }
  };
  return { api: createProviderVerificationApi({ profileStore: store, vault, modelCatalog: catalog }), profiles };
}
test("verification requires trusted authenticated owner and never accepts body owner", async () => {
  const { api } = setup();
  const result = await api.verify({ body: { userId: "owner" }, params: { profileId: "p1" } });
  assert.equal(result.status, 401);
});
test("verification marks profile ready only when the selected model is returned", async () => {
  const { api, profiles } = setup();
  const result = await api.verify({ auth: { userId: "owner" }, params: { profileId: "p1" } });
  assert.equal(result.status, 200);
  assert.equal(profiles.get("p1").status, "ready");
  assert.equal(JSON.stringify(result.body).includes(key), false);
});
test("model selection checks live catalog and preserves owner scope", async () => {
  const { api, profiles } = setup();
  const result = await api.selectModel({ auth: { userId: "owner" }, params: { profileId: "p1" }, body: { model: "gpt-other" } });
  assert.equal(result.status, 200);
  assert.equal(profiles.get("p1").model, "gpt-other");
  const denied = await api.selectModel({ auth: { userId: "intruder" }, params: { profileId: "p1" }, body: { model: "gpt-test" } });
  assert.equal(denied.status, 404);
});
test("model selection rejects models absent from the provider catalog", async () => {
  const { api, profiles } = setup();
  const result = await api.selectModel({ auth: { userId: "owner" }, params: { profileId: "p1" }, body: { model: "not-real" } });
  assert.equal(result.status, 422);
  assert.equal(profiles.get("p1").model, "gpt-test");
});
