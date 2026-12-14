import test from "node:test";
import assert from "node:assert/strict";
import { AIProviderGateway } from "./ai-provider-gateway.mjs";

const user = "user-1";
const profile = { id: "p1", providerId: "openai", model: "model-x", secretRef: "vault-ref", status: "ready", enabled: true };
test("gateway resolves credential server-side and passes it only to selected adapter", async () => {
  const calls = [];
  const gateway = new AIProviderGateway({
    vault: { async get(input) { calls.push({ vault: input }); return "secret-value-never-returned"; } },
    adapters: { openai: { async generate(p, request, credential) {
      calls.push({ adapter: { providerId: p.providerId, prompt: request.prompt, systemPrompt: request.systemPrompt, credential } });
      return { providerId: p.providerId, model: p.model, content: "answer", usage: null };
    } } }
  });
  const result = await gateway.generate({ userId: user, profiles: [profile], profileId: "p1", prompt: "hello" });
  assert.equal(result.content, "answer");
  assert.deepEqual(calls[0].vault, { userId: user, providerId: "openai", secretRef: "vault-ref" });
  assert.equal(calls[1].adapter.credential, "secret-value-never-returned");
  assert.ok(calls[1].adapter.systemPrompt.includes("ROLE: DEVELOPER"));
  assert.ok(calls[1].adapter.systemPrompt.includes("HUMAN CONTROL"));
});

test("gateway refuses unverified, disabled, or other profile ids before vault access", async () => {
  let reads = 0;
  const gateway = new AIProviderGateway({ vault: { async get() { reads++; return "secret"; } }, adapters: {} });
  await assert.rejects(() => gateway.generate({ userId: user, profiles: [{ ...profile, status: "configured_unverified" }], profileId: "p1", prompt: "hello" }), /not enabled and verified/);
  await assert.rejects(() => gateway.generate({ userId: user, profiles: [profile], profileId: "missing", prompt: "hello" }), /not found/);
  assert.equal(reads, 0);
});

test("gateway enforces request timeout and propagates cancellation", async () => {
  const gateway = new AIProviderGateway({
    vault: { async get() { return "secret-value-123456"; } },
    adapters: { openai: { async generate(_p, _r, _key, signal) {
      return new Promise((resolve, reject) => {
        if (signal.aborted) return reject(new Error("aborted"));
        signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      });
    } } }
  });
  await assert.rejects(() => gateway.generate({ userId: user, profiles: [profile], profileId: "p1", prompt: "hello", timeoutMs: 1000 }), error => error.category === "timeout");
  const controller = new AbortController();
  const pending = gateway.generate({ userId: user, profiles: [profile], profileId: "p1", prompt: "hello", timeoutMs: 5000, signal: controller.signal });
  controller.abort();
  await assert.rejects(() => pending, error => error.category === "cancelled");
});


test("gateway blocks malformed provider output before returning it", async () => {
  const gateway = new AIProviderGateway({
    vault: { async get() { return "secret-value-never-returned"; } },
    adapters: { openai: { async generate() {
      return { providerId: "anthropic", model: "model-x", content: "wrong provider", usage: null };
    } } }
  });
  await assert.rejects(
    () => gateway.generate({ userId: user, profiles: [profile], profileId: "p1", prompt: "hello" }),
    error => error.category === "invalid_output" && error.code === "provider_mismatch"
  );
});

test("gateway applies explicitly requested JSON validation", async () => {
  const gateway = new AIProviderGateway({
    vault: { async get() { return "secret-value-never-returned"; } },
    adapters: { openai: { async generate() {
      return { providerId: "openai", model: "model-x", content: "not-json", usage: null };
    } } }
  });
  await assert.rejects(
    () => gateway.generate({ userId: user, profiles: [profile], profileId: "p1", prompt: "hello", outputFormat: "json" }),
    error => error.category === "invalid_output" && error.code === "invalid_json"
  );
});
