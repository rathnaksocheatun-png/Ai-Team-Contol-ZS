import test from "node:test";
import assert from "node:assert/strict";
import { AIProviderAdapter, ProviderRequestError, createDefaultProviderAdapters } from "./ai-provider-adapters.mjs";

const profile = (providerId, model = "test-model") => ({ providerId, model });
const ok = data => ({ ok: true, status: 200, async json() { return data; } });

test("OpenAI adapter sends bearer auth and normalizes response", async () => {
  let call;
  const adapter = new AIProviderAdapter({ providerId: "openai", fetchImpl: async (...args) => { call = args; return ok({ choices: [{ message: { content: "hello" } }], usage: { prompt_tokens: 3, completion_tokens: 4, total_tokens: 7 } }); } });
  const result = await adapter.generate(profile("openai"), { prompt: "hi", maxOutputTokens: 99 }, "private-key-123456789");
  assert.equal(call[0], "https://api.openai.com/v1/chat/completions");
  assert.equal(call[1].headers.Authorization, "Bearer private-key-123456789");
  assert.equal(result.content, "hello");
  assert.deepEqual(result.usage, { inputTokens: 3, outputTokens: 4, totalTokens: 7 });
});

test("Anthropic adapter uses API-key header and parses text blocks", async () => {
  let call;
  const adapter = new AIProviderAdapter({ providerId: "anthropic", fetchImpl: async (...args) => { call = args; return ok({ content: [{ type: "text", text: "Claude reply" }], usage: { input_tokens: 2, output_tokens: 5 } }); } });
  const result = await adapter.generate(profile("anthropic"), { prompt: "hi", maxOutputTokens: 50 }, "anthropic-secret-123456");
  assert.equal(call[1].headers["x-api-key"], "anthropic-secret-123456");
  assert.equal(call[1].headers["anthropic-version"], "2023-06-01");
  assert.equal(result.content, "Claude reply");
  assert.deepEqual(result.usage, { inputTokens: 2, outputTokens: 5 });
});

test("Gemini adapter keeps key out of URL and parses candidates", async () => {
  let call;
  const adapter = new AIProviderAdapter({ providerId: "google", fetchImpl: async (...args) => { call = args; return ok({ candidates: [{ content: { parts: [{ text: "Gemini reply" }] } }], usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 6, totalTokenCount: 10 } }); } });
  const result = await adapter.generate(profile("google", "gemini-test"), { prompt: "hi", maxOutputTokens: 50 }, "google-secret-123456");
  assert.equal(call[0], "https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent");
  assert.equal(call[1].headers["x-goog-api-key"], "google-secret-123456");
  assert.equal(result.content, "Gemini reply");
  assert.equal(call[0].includes("google-secret"), false);
});

test("DeepSeek adapter uses its fixed endpoint", async () => {
  let call;
  const adapter = new AIProviderAdapter({ providerId: "deepseek", fetchImpl: async (...args) => { call = args; return ok({ choices: [{ message: { content: "DeepSeek reply" } }] }); } });
  const result = await adapter.generate(profile("deepseek"), { prompt: "hi", maxOutputTokens: 50 }, "deepseek-secret-123456");
  assert.equal(call[0], "https://api.deepseek.com/chat/completions");
  assert.equal(result.content, "DeepSeek reply");
});

test("Grok adapter uses the xAI endpoint and OpenAI-compatible response format", async () => {
  let call;
  const adapter = new AIProviderAdapter({ providerId: "xai", fetchImpl: async (...args) => { call = args; return ok({ choices: [{ message: { content: "Grok reply" } }], usage: { prompt_tokens: 8, completion_tokens: 9, total_tokens: 17 } }); } });
  const result = await adapter.generate(profile("xai", "grok-test"), { prompt: "hi", maxOutputTokens: 50 }, "xai-secret-123456789");
  assert.equal(call[0], "https://api.x.ai/v1/chat/completions");
  assert.equal(call[1].headers.Authorization, "Bearer xai-secret-123456789");
  assert.equal(result.content, "Grok reply");
  assert.deepEqual(result.usage, { inputTokens: 8, outputTokens: 9, totalTokens: 17 });
});

test("provider failures are sanitized and do not expose response bodies", async () => {
  const adapter = new AIProviderAdapter({ providerId: "openai", fetchImpl: async () => ({ ok: false, status: 429, async text() { return "private provider details"; } }) });
  await assert.rejects(() => adapter.generate(profile("openai"), { prompt: "hi", maxOutputTokens: 10 }, "credential-secret-123456"), error => {
    assert.ok(error instanceof ProviderRequestError);
    assert.equal(error.category, "rate_limited");
    assert.equal(error.message.includes("private provider details"), false);
    assert.equal(error.message.includes("credential-secret"), false);
    return true;
  });
});

test("network errors are normalized and no arbitrary base URL is accepted", async () => {
  const adapter = new AIProviderAdapter({ providerId: "openai", fetchImpl: async () => { throw new Error("sensitive request details"); } });
  await assert.rejects(() => adapter.generate(profile("openai"), { prompt: "hi", maxOutputTokens: 10 }, "credential-secret-123456"), /network/);
  assert.throws(() => new AIProviderAdapter({ providerId: "custom" }), /Unsupported/);
  assert.equal(Object.keys(createDefaultProviderAdapters({ fetchImpl: async () => ok({}) })).length, 5);
});

test("rejects invalid prompt, credential, and mismatched adapter", async () => {
  const adapter = new AIProviderAdapter({ providerId: "openai", fetchImpl: async () => ok({ choices: [{ message: { content: "ok" } }] }) });
  await assert.rejects(() => adapter.generate(profile("openai"), { prompt: "", maxOutputTokens: 1 }, "credential-secret-123456"), /Prompt/);
  await assert.rejects(() => adapter.generate(profile("openai"), { prompt: "hi", maxOutputTokens: 1 }, "short"), /credential/);
  await assert.rejects(() => adapter.generate(profile("google"), { prompt: "hi", maxOutputTokens: 1 }, "credential-secret-123456"), /mismatch/);
});
