import test from "node:test";
import assert from "node:assert/strict";
import { validateAIProviderOutput, AIProviderOutputValidationError } from "./ai-provider-output-validator.mjs";

const valid = (overrides = {}) => ({
  providerId: "openai", model: "model-x", content: "A valid answer.", usage: null, ...overrides
});

test("accepts a valid provider envelope and returns a frozen normalized result", () => {
  const result = validateAIProviderOutput(valid(), { expectedProviderId: "openai", expectedModel: "model-x" });
  assert.equal(result.content, "A valid answer.");
  assert.equal(Object.isFrozen(result), true);
});

test("rejects invalid envelopes, provider/model mismatches and empty content", () => {
  const cases = [
    [null, "invalid_envelope"],
    [valid({ providerId: "xai" }), "provider_mismatch"],
    [valid({ model: "other" }), "model_mismatch"],
    [valid({ content: "  " }), "empty_content"],
    [valid({ content: "x".repeat(100001) }), "content_too_large"],
    [valid({ content: "bad\u0000text" }), "invalid_control_character"]
  ];
  for (const [output, code] of cases) {
    assert.throws(() => validateAIProviderOutput(output, { expectedProviderId: "openai", expectedModel: "model-x" }),
      error => error instanceof AIProviderOutputValidationError && error.code === code);
  }
});

test("rejects credentials echoed into output and malformed usage metadata", () => {
  const credential = "very-long-test-credential-value";
  assert.throws(() => validateAIProviderOutput(valid({ content: "echo " + credential }), {
    expectedProviderId: "openai", expectedModel: "model-x", credential
  }), error => error.code === "credential_leak");
  assert.throws(() => validateAIProviderOutput(valid({ usage: { totalTokens: -1 } }), {
    expectedProviderId: "openai", expectedModel: "model-x"
  }), error => error.code === "invalid_usage");
  assert.throws(() => validateAIProviderOutput(valid({ usage: { secret: 2 } }), {
    expectedProviderId: "openai", expectedModel: "model-x"
  }), error => error.code === "invalid_usage");
});

test("validates JSON only when explicitly requested", () => {
  const output = valid({ content: '{"ok":true}' });
  assert.equal(validateAIProviderOutput(output, {
    expectedProviderId: "openai", expectedModel: "model-x", outputFormat: "json"
  }).content, '{"ok":true}');
  assert.throws(() => validateAIProviderOutput(valid({ content: "not json" }), {
    expectedProviderId: "openai", expectedModel: "model-x", outputFormat: "json"
  }), error => error.code === "invalid_json");
});

test("rejects invalid validator configuration", () => {
  assert.throws(() => validateAIProviderOutput(valid(), { expectedProviderId: "unknown", expectedModel: "model-x" }), /Expected provider/);
  assert.throws(() => validateAIProviderOutput(valid(), { expectedProviderId: "openai", expectedModel: "model-x", outputFormat: "xml" }), /Output format/);
});
