import test from "node:test";
import assert from "node:assert/strict";
import { createProviderManagementApi } from "./provider-management-api.mjs";
import { ProviderCredentialService } from "./provider-credential-service.mjs";

const key = "test-provider-credential-123456";
function setup({ authorizePaidUsage = null } = {}) {
  const secrets = new Map();
  const profiles = new Map();
  let next = 0;
  const vault = {
    async put({ userId, providerId, credential }) {
      const secretRef = "vault-" + (++next);
      secrets.set(secretRef, { userId, providerId, credential });
      return secretRef;
    },
    async get({ userId, providerId, secretRef }) {
      const item = secrets.get(secretRef);
      if (!item || item.userId !== userId || item.providerId !== providerId) throw Error("not found");
      return item.credential;
    },
    async delete({ userId, secretRef }) {
      const item = secrets.get(secretRef);
      if (item && item.userId !== userId) throw Error("not found");
      secrets.delete(secretRef);
    }
  };
  const store = {
    async get(userId, id) { const item = profiles.get(id); return item?.userId === userId ? structuredClone(item.profile) : null; },
    async save(userId, profile) { profiles.set(profile.id, { userId, profile: structuredClone(profile) }); },
    async delete(userId, id) { if (profiles.get(id)?.userId === userId) profiles.delete(id); },
    async list(userId) { return [...profiles.values()].filter(x => x.userId === userId).map(x => structuredClone(x.profile)); }
  };
  const credentialService = new ProviderCredentialService({ vault, store, makeId: () => "profile-" + next });
  let generationCalls = 0;
  const gateway = { async generate({ userId, profiles: list, profileId, prompt }) {
    generationCalls++;
    if (prompt === "limit") { const error = new Error("limit"); error.category = "rate_limited"; throw error; }
    const profile = list.find(x => x.id === profileId);
    if (!profile || profile.status !== "ready" || !profile.enabled) throw Error("Selected provider is not enabled and verified.");
    const credential = await vault.get({ userId, providerId: profile.providerId, secretRef: profile.secretRef });
    return { providerId: profile.providerId, model: profile.model, content: "mock:" + prompt, usage: null, credential };
  } };
  return { api: createProviderManagementApi({ credentialService, profileStore: store, gateway, authorizePaidUsage }), profiles, secrets, get generationCalls() { return generationCalls; } };
}

test("all endpoints require trusted request.auth.userId, not body userId", async () => {
  const { api } = setup();
  const result = await api.list({ body: { userId: "attacker" } });
  assert.equal(result.status, 401);
  assert.deepEqual(result.body, { error: "unauthorized" });
});

test("add and list return safe metadata and never echo the credential", async () => {
  const { api, secrets } = setup();
  const added = await api.add({ auth: { userId: "owner" }, body: { providerId: "openai", model: "test-model", credential: key, billingMode: "free_tier" } });
  assert.equal(added.status, 201);
  assert.equal(added.body.provider.status, "configured_unverified");
  assert.equal(JSON.stringify(added.body).includes(key), false);
  assert.equal("secretRef" in added.body.provider, false);
  assert.equal(secrets.size, 1);
  const listed = await api.list({ auth: { userId: "owner" } });
  assert.equal(listed.status, 200);
  assert.equal(listed.body.providers.length, 1);
  assert.equal(JSON.stringify(listed.body).includes(key), false);
});

test("replace resets verification and remove is owner scoped", async () => {
  const { api } = setup();
  const added = await api.add({ auth: { userId: "owner" }, body: { providerId: "google", model: "test-model", credential: key, billingMode: "free_tier" } });
  const id = added.body.provider.id;
  const denied = await api.replace({ auth: { userId: "other" }, params: { profileId: id }, body: { credential: "replacement-credential-123456" } });
  assert.equal(denied.status, 404);
  const replaced = await api.replace({ auth: { userId: "owner" }, params: { profileId: id }, body: { credential: "replacement-credential-123456" } });
  assert.equal(replaced.status, 200);
  assert.equal(replaced.body.provider.status, "configured_unverified");
  const removed = await api.remove({ auth: { userId: "owner" }, params: { profileId: id } });
  assert.deepEqual(removed, { status: 200, body: { removed: true } });
});

test("Grok can be registered as an unverified provider without exposing credentials", async () => {
  const { api } = setup();
  const added = await api.add({ auth: { userId: "owner" }, body: { providerId: "xai", model: "grok-test", credential: key, billingMode: "free_tier" } });
  assert.equal(added.status, 201);
  assert.equal(added.body.provider.providerId, "xai");
  assert.equal(added.body.provider.status, "configured_unverified");
  assert.equal(JSON.stringify(added.body).includes(key), false);
});

test("generation response is normalized and does not expose credentials", async () => {
  const { api, profiles } = setup();
  const added = await api.add({ auth: { userId: "owner" }, body: { providerId: "deepseek", model: "test-model", credential: key, billingMode: "free_tier" } });
  const id = added.body.provider.id;
  const stored = profiles.get(id).profile;
  stored.status = "ready";
  profiles.set(id, { userId: "owner", profile: stored });
  const result = await api.generate({ auth: { userId: "owner" }, body: { profileId: id, mode: "free", acknowledgedFreeTierRisk: true, prompt: "hello" } });
  assert.equal(result.status, 200);
  assert.equal(result.body.content, "mock:hello");
  assert.equal(JSON.stringify(result.body).includes(key), false);
});

test("generation rejects unverified profiles without exposing internal error text", async () => {
  const { api } = setup();
  const added = await api.add({ auth: { userId: "owner" }, body: { providerId: "anthropic", model: "test-model", credential: key, billingMode: "free_tier" } });
  const result = await api.generate({ auth: { userId: "owner" }, body: { profileId: added.body.provider.id, mode: "free", acknowledgedFreeTierRisk: true, prompt: "hello" } });
  assert.equal(result.status, 409);
  assert.deepEqual(result.body, { error: "provider_not_ready" });
});

test("generation returns manual same-mode alternatives after a provider limit without automatic fallback", async () => {
  const { api, profiles } = setup();
  const first = await api.add({ auth: { userId: "owner" }, body: { providerId: "openai", model: "gpt-free", credential: key, billingMode: "free_tier" } });
  const second = await api.add({ auth: { userId: "owner" }, body: { providerId: "xai", model: "grok-free", credential: key, billingMode: "free_tier" } });
  for (const item of [first, second]) { const stored = profiles.get(item.body.provider.id).profile; stored.status = "ready"; profiles.set(stored.id, { userId: "owner", profile: stored }); }
  const result = await api.generate({ auth: { userId: "owner" }, body: { profileId: first.body.provider.id, mode: "free", acknowledgedFreeTierRisk: true, prompt: "limit" } });
  assert.equal(result.status, 429);
  assert.equal(result.body.error, "provider_limit_reached");
  assert.equal(result.body.manualSelectionRequired, true);
  assert.equal(result.body.automaticFallback, false);
  assert.equal(result.body.alternatives[0].profileId, second.body.provider.id);
});

test("billing mode can be changed for an existing profile without exposing its secret", async () => {
  const { api } = setup();
  const added = await api.add({ auth: { userId: "owner" }, body: { providerId: "openai", model: "test-model", credential: key, billingMode: "unknown" } });
  const id = added.body.provider.id;
  const changed = await api.setBillingMode({ auth: { userId: "owner" }, params: { profileId: id }, body: { billingMode: "free_tier" } });
  assert.equal(changed.status, 200);
  assert.equal(changed.body.provider.billingMode, "free_tier");
  assert.equal(JSON.stringify(changed.body).includes(key), false);
  const invalid = await api.setBillingMode({ auth: { userId: "owner" }, params: { profileId: id }, body: { billingMode: "free" } });
  assert.equal(invalid.status, 400);
});


test("free-tier generation requires an explicit billing-risk acknowledgement before provider invocation", async () => {
  const fixture = setup();
  const added = await fixture.api.add({ auth: { userId: "owner" }, body: { providerId: "openai", model: "test-model", credential: key, billingMode: "free_tier" } });
  const profile = fixture.profiles.get(added.body.provider.id).profile;
  profile.status = "ready";
  fixture.profiles.set(profile.id, { userId: "owner", profile });
  const result = await fixture.api.generate({ auth: { userId: "owner" }, body: { profileId: profile.id, mode: "free", acknowledgedFreeTierRisk: true, prompt: "hello" } });
  assert.equal(result.status, 400);
  assert.equal(fixture.generationCalls, 0);
});

test("paid provider generation is blocked without trusted server-side adult approval", async () => {
  const fixture = setup();
  const added = await fixture.api.add({ auth: { userId: "owner" }, body: { providerId: "openai", model: "test-model", credential: key, billingMode: "paid" } });
  const profile = fixture.profiles.get(added.body.provider.id).profile;
  profile.status = "ready";
  fixture.profiles.set(profile.id, { userId: "owner", profile });
  const result = await fixture.api.generate({ auth: { userId: "owner" }, body: { profileId: profile.id, mode: "paid", acknowledgedPaidUsage: true, prompt: "hello" } });
  assert.equal(result.status, 403);
  assert.equal(fixture.generationCalls, 0);
});

test("paid provider generation requires both explicit acknowledgement and trusted server authorization", async () => {
  const fixture = setup({ authorizePaidUsage: async ({ userId, profileId, providerId }) =>
    userId === "owner" && profileId === "profile-1" && providerId === "openai"
  });
  const added = await fixture.api.add({ auth: { userId: "owner" }, body: { providerId: "openai", model: "test-model", credential: key, billingMode: "paid" } });
  const profile = fixture.profiles.get(added.body.provider.id).profile;
  profile.status = "ready";
  fixture.profiles.set(profile.id, { userId: "owner", profile });
  const missingAck = await fixture.api.generate({ auth: { userId: "owner" }, body: { profileId: profile.id, mode: "paid", prompt: "hello" } });
  assert.equal(missingAck.status, 400);
  assert.equal(fixture.generationCalls, 0);
  const accepted = await fixture.api.generate({ auth: { userId: "owner" }, body: { profileId: profile.id, mode: "paid", acknowledgedPaidUsage: true, prompt: "hello" } });
  assert.equal(accepted.status, 200);
  assert.equal(fixture.generationCalls, 1);
});
