import test from "node:test";
import assert from "node:assert/strict";
import { callAIProvider } from "../backend/providers/adapters.mjs";

const cases = [
  ["openai", "https://api.openai.com/v1/responses", { output_text: "OpenAI response", usage: { input_tokens: 11, output_tokens: 7 } }],
  ["anthropic", "https://api.anthropic.com/v1/messages", { content: [{ type: "text", text: "Claude response" }], usage: { input_tokens: 11, output_tokens: 7 } }],
  ["google", "https://generativelanguage.googleapis.com/v1beta/models/model-test:generateContent", { candidates: [{ content: { parts: [{ text: "Gemini response" }] } }], usageMetadata: { promptTokenCount: 11, candidatesTokenCount: 7 } }],
  ["deepseek", "https://api.deepseek.com/chat/completions", { choices: [{ message: { content: "DeepSeek response" } }], usage: { prompt_tokens: 11, completion_tokens: 7 } }],
  ["xai", "https://api.x.ai/v1/chat/completions", { choices: [{ message: { content: "Grok response" } }], usage: { prompt_tokens: 11, completion_tokens: 7 } }]
];

for (const [providerId, expectedUrl, responseBody] of cases) {
  test("calls the fixed endpoint and parses " + providerId, async () => {
    let captured;
    const result = await callAIProvider({
      providerId, apiKey: "test-api-key-123", model: "model-test", prompt: "Review this plan",
      fetchImpl: async (url, options) => {
        captured = { url: String(url), options };
        return { ok: true, async json() { return responseBody; } };
      }
    });
    assert.equal(captured.url, expectedUrl);
    assert.equal(captured.options.method, "POST");
    assert.equal(result.providerId, providerId);
    assert.match(result.text, /response/);
    assert.deepEqual(result.usage, { inputTokens: 11, outputTokens: 7, totalTokens: 18 });
    assert.ok(!JSON.stringify(result).includes("test-api-key"));
  });
}

test("never accepts a caller-supplied endpoint", async () => {
  await assert.rejects(callAIProvider({
    providerId: "https://attacker.invalid", apiKey: "test-api-key", model: "m", prompt: "p"
  }), /Unsupported AI provider/);
});

test("normalizes provider errors without returning raw response bodies", async () => {
  await assert.rejects(callAIProvider({
    providerId: "openai", apiKey: "test-api-key", model: "m", prompt: "p",
    fetchImpl: async () => ({ ok: false, status: 401, async json() { return { error: "secret diagnostic" }; } })
  }), error => error.statusCode === 502 && !error.message.includes("secret diagnostic"));
});

test("rejects provider responses larger than one MiB", async () => {
  const oversized = JSON.stringify({ output_text: "x".repeat(1024 * 1024 + 100) });
  await assert.rejects(callAIProvider({
    providerId: "openai", apiKey: "test-api-key", model: "m", prompt: "p",
    fetchImpl: async () => new Response(oversized, {
      status: 200,
      headers: { "content-type": "application/json" }
    })
  }), /exceeded the allowed size/);
});

test("rejects invalid provider timeout settings before making a request", async () => {
  let called = false;
  await assert.rejects(callAIProvider({
    providerId: "openai", apiKey: "test-api-key", model: "m", prompt: "p",
    timeoutMs: 0,
    fetchImpl: async () => { called = true; return new Response("{}"); }
  }), /timeout must be between/);
  assert.equal(called, false);
});

test("disables HTTP redirects and rejects API keys containing whitespace", async () => {
  let capturedOptions;
  await callAIProvider({
    providerId: "openai", apiKey: "test-api-key-123", model: "m", prompt: "p",
    fetchImpl: async (_url, options) => {
      capturedOptions = options;
      return { ok: true, async json() { return { output_text: "ok" }; } };
    }
  });
  assert.equal(capturedOptions.redirect, "error");
  await assert.rejects(callAIProvider({
    providerId: "openai", apiKey: "bad key\nheader", model: "m", prompt: "p",
    fetchImpl: async () => { throw new Error("must not fetch"); }
  }), /valid provider API key/);
});

test("fails closed on Gemini usage when totalTokenCount exceeds prompt plus candidate tokens", async () => {
  const result = await callAIProvider({
    providerId: "google", apiKey: "test-api-key-123", model: "gemini-test", prompt: "p",
    fetchImpl: async () => ({
      ok: true,
      async json() {
        return {
          candidates: [{ content: { parts: [{ text: "Gemini response" }] } }],
          usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 100 }
        };
      }
    })
  });
  assert.equal(result.usage, null);
});
