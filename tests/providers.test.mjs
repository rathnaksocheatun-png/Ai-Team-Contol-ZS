import test from "node:test";
import assert from "node:assert/strict";
import { getProviderCatalog } from "../backend/providers/catalog.mjs";

test("catalog lists all five planned AI providers without enabling calls", () => {
  const providers = getProviderCatalog();
  assert.deepEqual(providers.map(provider => provider.id), ["openai", "anthropic", "google", "deepseek", "xai"]);
  assert.ok(providers.every(provider => provider.connected === false));
  assert.ok(providers.every(provider => provider.executionEnabled === false));
  assert.ok(providers.every(provider => provider.status === "adapter_pending"));
  assert.ok(providers.every(provider => !Object.keys(provider).some(key => /key|secret|token/i.test(key))));
});
