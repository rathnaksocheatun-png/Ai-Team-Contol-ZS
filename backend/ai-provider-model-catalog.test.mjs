import test from "node:test";
import assert from "node:assert/strict";
import { AIProviderModelCatalog, ModelCatalogError } from "./ai-provider-model-catalog.mjs";
const ok = data => ({ ok: true, status: 200, async json() { return data; } });
const key = "fake-provider-key-123456789";
test("model catalog uses fixed provider endpoints and header credentials", async () => {
  const calls = [];
  const catalog = new AIProviderModelCatalog({ fetchImpl: async (url, options) => {
    calls.push({ url, options });
    if (url.includes("generativelanguage")) return ok({ models: [{ name: "models/gemini-test" }] });
    if (url.includes("anthropic")) return ok({ data: [{ id: "claude-test" }] });
    if (url.includes("deepseek")) return ok({ data: [{ id: "deepseek-chat" }] });
    if (url.includes("api.x.ai")) return ok({ data: [{ id: "grok-test" }] });
    return ok({ data: [{ id: "gpt-test" }] });
  }});
  assert.deepEqual(await catalog.listModels("openai", key), ["gpt-test"]);
  assert.deepEqual(await catalog.listModels("anthropic", key), ["claude-test"]);
  assert.deepEqual(await catalog.listModels("google", key), ["gemini-test"]);
  assert.deepEqual(await catalog.listModels("deepseek", key), ["deepseek-chat"]);
  assert.deepEqual(await catalog.listModels("xai", key), ["grok-test"]);
  assert.equal(calls[0].options.headers.Authorization, "Bearer " + key);
  assert.equal(calls[1].options.headers["x-api-key"], key);
  assert.equal(calls[2].options.headers["x-goog-api-key"], key);
  assert.equal(calls[3].options.headers.Authorization, "Bearer " + key);
  assert.equal(calls[4].url, "https://api.x.ai/v1/models");
  assert.equal(calls[4].options.headers.Authorization, "Bearer " + key);
  assert.equal(calls.some(x => x.url.includes(key)), false);
});
test("verification requires selected model to be present", async () => {
  const catalog = new AIProviderModelCatalog({ fetchImpl: async () => ok({ data: [{ id: "gpt-test" }] }) });
  assert.deepEqual(await catalog.verify("openai", key, "gpt-test"), { verified: true, models: ["gpt-test"], reason: "verified" });
  assert.equal((await catalog.verify("openai", key, "missing-model")).verified, false);
});
test("provider errors are sanitized", async () => {
  const catalog = new AIProviderModelCatalog({ fetchImpl: async () => ({ ok: false, status: 401, async text() { return "secret details"; } }) });
  await assert.rejects(() => catalog.listModels("openai", key), error => {
    assert.ok(error instanceof ModelCatalogError);
    assert.equal(error.category, "authentication");
    assert.equal(error.message.includes(key), false);
    assert.equal(error.message.includes("secret details"), false);
    return true;
  });
});
test("rejects unsupported provider and malformed credential", async () => {
  const catalog = new AIProviderModelCatalog({ fetchImpl: async () => ok({ data: [] }) });
  await assert.rejects(() => catalog.listModels("custom", key), /Unsupported/);
  await assert.rejects(() => catalog.listModels("openai", "short"), /Credential/);
});
