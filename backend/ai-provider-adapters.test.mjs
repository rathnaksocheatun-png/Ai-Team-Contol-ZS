import test from "node:test";
import assert from "node:assert/strict";
import { AIProviderAdapter, ProviderRequestError, createDefaultProviderAdapters } from "./ai-provider-adapters.mjs";

const profile = (providerId, model = "test-model") => ({ providerId, model });
const ok = data => ({ ok: true, status: 200, async json() { return data; } });

test("OpenAI adapter sends bearer auth and normalizes response", async () => {
  let call;
  const adapter = new AIProviderAdapter({ providerId: "openai", fetchImpl: async (...args) => { call = args; return ok({ choices: [{ message: { content: "hello" } }], usage: { prompt_tokens: 3, completion_tokens: 4, total_tokens: 7 } }); } });
  const result = await adapter.generate(profile("openai"), { prompt: "hi", systemPrompt: "system-openai", maxOutputTokens: 99 }, "private-key-123456789");
  assert.equal(call[0], "https://api.openai.com/v1/chat/completions");
  assert.equal(call[1].headers.Authorization, "Bearer private-key-123456789");
  assert.equal(call[1].body.includes("system-openai"), true);
  assert.equal(JSON.parse(call[1].body).messages[0].role, "system");
  assert.equal(result.content, "hello");
  assert.deepEqual(result.usage, { inputTokens: 3, outputTokens: 4, totalTokens: 7 });
});

test("Anthropic adapter uses API-key header and parses text blocks", async () => {
  let call;
  const adapter = new AIProviderAdapter({ providerId: "anthropic", fetchImpl: async (...args) => { call = args; return ok({ content: [{ type: "text", text: "Claude reply" }], usage: { input_tokens: 2, output_tokens: 5 } }); } });
  const result = await adapter.generate(profile("anthropic"), { prompt: "hi", systemPrompt: "system-anthropic", maxOutputTokens: 50 }, "anthropic-secret-123456");
  assert.equal(call[1].headers["x-api-key"], "anthropic-secret-123456");
  assert.equal(call[1].headers["anthropic-version"], "2023-06-01");
  assert.equal(JSON.parse(call[1].body).system, "system-anthropic");
  assert.equal(result.content, "Claude reply");
  assert.deepEqual(result.usage, { inputTokens: 2, outputTokens: 5 });
});

test("Gemini adapter keeps key out of URL and parses candidates", async () => {
  let call;
  const adapter = new AIProviderAdapter({ providerId: "google", fetchImpl: async (...args) => { call = args; return ok({ candidates: [{ content: { parts: [{ text: "Gemini reply" }] } }], usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 6, totalTokenCount: 10 } }); } });
  const result = await adapter.generate(profile("google", "gemini-test"), { prompt: "hi", systemPrompt: "system-google", maxOutputTokens: 50 }, "google-secret-123456");
  assert.equal(call[0], "https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent");
  assert.equal(call[1].headers["x-goog-api-key"], "google-secret-123456");
  assert.equal(JSON.parse(call[1].body).systemInstruction.parts[0].text, "system-google");
  assert.equal(result.content, "Gemini reply");
  assert.equal(call[0].includes("google-secret"), false);
});

test("DeepSeek adapter uses its fixed endpoint", async () => {
  let call;
  const adapter = new AIProviderAdapter({ providerId: "deepseek", fetchImpl: async (...args) => { call = args; return ok({ choices: [{ message: { content: "DeepSeek reply" } }] }); } });
  const result = await adapter.generate(profile("deepseek"), { prompt: "hi", systemPrompt: "system-deepseek", maxOutputTokens: 50 }, "deepseek-secret-123456");
  assert.equal(call[0], "https://api.deepseek.com/chat/completions");
  assert.equal(JSON.parse(call[1].body).messages[0].role, "system");
  assert.equal(result.content, "DeepSeek reply");
});

test("Grok adapter uses the xAI endpoint and OpenAI-compatible response format", async () => {
  let call;
  const adapter = new AIProviderAdapter({ providerId: "xai", fetchImpl: async (...args) => { call = args; return ok({ choices: [{ message: { content: "Grok reply" } }], usage: { prompt_tokens: 8, completion_tokens: 9, total_tokens: 17 } }); } });
  const result = await adapter.generate(profile("xai", "grok-test"), { prompt: "hi", systemPrompt: "system-xai", maxOutputTokens: 50 }, "xai-secret-123456789");
  assert.equal(call[0], "https://api.x.ai/v1/chat/completions");
  assert.equal(JSON.parse(call[1].body).messages[0].content, "system-xai");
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


test("provider errors distinguish rate limits, exhausted quota, billing, auth and rejected requests", async () => {
  const cases = [
    { status: 429, body: { error: { type: "rate_limit_error" } }, expected: "rate_limited" },
    { status: 429, body: { error: { code: "insufficient_quota" } }, expected: "quota_exceeded" },
    { status: 402, body: { error: { code: "payment_required" } }, expected: "billing_error" },
    { status: 401, body: { error: { code: "invalid_api_key" } }, expected: "authentication" },
    { status: 400, body: { error: { code: "invalid_model" } }, expected: "request_rejected" },
    { status: 503, body: { error: { code: "upstream_busy" } }, expected: "provider_unavailable" }
  ];
  for (const item of cases) {
    const adapter = new AIProviderAdapter({
      providerId: "openai",
      fetchImpl: async () => ({
        ok: false,
        status: item.status,
        headers: { get() { return null; } },
        async json() { return item.body; }
      })
    });
    await assert.rejects(
      () => adapter.generate(profile("openai"), { prompt: "hi", maxOutputTokens: 10 }, "credential-secret-123456"),
      error => error.category === item.expected
    );
  }
});

test("provider adapter parses Retry-After seconds and HTTP date without exposing response metadata", async () => {
  const adapter = new AIProviderAdapter({
    providerId: "openai",
    fetchImpl: async () => ({
      ok: false,
      status: 429,
      headers: { get(name) { return name.toLowerCase() === "retry-after" ? "12" : null; } },
      async json() { return { error: { type: "rate_limit_error", message: "private response text" } }; }
    })
  });
  await assert.rejects(
    () => adapter.generate(profile("openai"), { prompt: "hi", maxOutputTokens: 10 }, "credential-secret-123456"),
    error => {
      assert.equal(error.category, "rate_limited");
      assert.equal(error.retryAfterMs, 12000);
      assert.equal(error.message.includes("private response text"), false);
      assert.equal(error.message.includes("credential-secret"), false);
      return true;
    }
  );
});

test("provider adapter bounds Retry-After values and ignores invalid headers", async () => {
  for (const [header, expected] of [["invalid", null], ["999999999", 86400000]]) {
    const adapter = new AIProviderAdapter({
      providerId: "openai",
      fetchImpl: async () => ({
        ok: false, status: 429,
        headers: { get() { return header; } },
        async json() { return { error: { type: "rate_limit_error" } }; }
      })
    });
    await assert.rejects(
      () => adapter.generate(profile("openai"), { prompt: "hi", maxOutputTokens: 10 }, "credential-secret-123456"),
      error => error.retryAfterMs === expected
    );
  }
});


test("provider adapter accepts Retry-After HTTP-date hints", async () => {
  const retryAt = new Date(Date.now() + 5000).toUTCString();
  const adapter = new AIProviderAdapter({
    providerId: "openai",
    fetchImpl: async () => ({
      ok: false,
      status: 429,
      headers: { get(name) { return name.toLowerCase() === "retry-after" ? retryAt : null; } },
      async json() { return { error: { type: "rate_limit_error" } }; }
    })
  });
  await assert.rejects(
    () => adapter.generate(profile("openai"), { prompt: "hi", maxOutputTokens: 10 }, "credential-secret-123456"),
    error => {
      assert.equal(error.category, "rate_limited");
      assert.ok(error.retryAfterMs >= 0 && error.retryAfterMs <= 5000);
      return true;
    }
  );
});


test("quota classification uses explicit known codes and does not guess from broad text matches", async () => {
  const cases = [
    { status: 429, body: { error: { code: "usage_limit_reached" } }, expected: "quota_exceeded" },
    { status: 429, body: { error: { code: "quota_warning" } }, expected: "rate_limited" },
    { status: 429, body: { error: { code: "credit_empty_hint" } }, expected: "rate_limited" },
    { status: 403, body: { error: { code: "forbidden" } }, expected: "authentication" },
    { status: 403, body: { error: { code: "policy_blocked" } }, expected: "request_rejected" }
  ];
  for (const item of cases) {
    const adapter = new AIProviderAdapter({
      providerId: "openai",
      fetchImpl: async () => ({
        ok: false, status: item.status,
        headers: { get() { return null; } },
        async json() { return item.body; }
      })
    });
    await assert.rejects(
      () => adapter.generate(profile("openai"), { prompt: "hi", maxOutputTokens: 10 }, "credential-secret-123456"),
      error => error.category === item.expected && error.providerId === "openai"
    );
  }
});
