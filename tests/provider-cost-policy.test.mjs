import test from "node:test";
import assert from "node:assert/strict";
import {
  parseProviderPricingConfig, parseMonthlyBudgetMicros,
  estimateMaximumProviderCost, calculateProviderUsageCost
} from "../backend/providers/cost-policy.mjs";

const pricing = parseProviderPricingConfig({
  openai: { model: "model-test", inputMicrosPerMillionTokens: 2_000_000, outputMicrosPerMillionTokens: 8_000_000 }
}).openai;

test("parses trusted model pricing and rejects unknown providers", () => {
  assert.equal(pricing.model, "model-test");
  assert.throws(() => parseProviderPricingConfig({ attacker: { model: "m", inputMicrosPerMillionTokens: 1, outputMicrosPerMillionTokens: 1 } }), /Unsupported provider/);
  assert.throws(() => parseProviderPricingConfig("{bad json"), /valid JSON/);
});

test("monthly budget enforces explicit zero default and $1.00 aggregate ceiling", () => {
  assert.equal(parseMonthlyBudgetMicros("0"), 0);
  assert.equal(parseMonthlyBudgetMicros("1000000"), 1_000_000);
  assert.throws(() => parseMonthlyBudgetMicros("1000001"), /cannot exceed the \$1\.00/);
  assert.throws(() => parseMonthlyBudgetMicros("-1"), /non-negative integer/);
  assert.throws(() => parseMonthlyBudgetMicros("1.5"), /non-negative integer/);
});

test("reserves a conservative maximum using input bytes and output token ceiling", () => {
  const maximum = estimateMaximumProviderCost({
    providerId: "openai", model: "model-test", promptBytes: 1000,
    maxOutputTokens: 100, pricing
  });
  assert.equal(maximum, 2800);
  assert.throws(() => estimateMaximumProviderCost({
    providerId: "openai", model: "different-model", promptBytes: 1000,
    maxOutputTokens: 100, pricing
  }), /No trusted pricing/);
});

test("calculates actual provider usage in integer micro-USD", () => {
  assert.equal(calculateProviderUsageCost({
    usage: { inputTokens: 500, outputTokens: 100 }, pricing
  }), 1800);
  assert.equal(calculateProviderUsageCost({ usage: null, pricing }), null);
  assert.equal(calculateProviderUsageCost({
    usage: { inputTokens: 1, outputTokens: 1 },
    pricing: { ...pricing, inputMicrosPerMillionTokens: -1 }
  }), null);
  assert.throws(() => estimateMaximumProviderCost({
    providerId: "openai", model: "model-test", promptBytes: 1000,
    maxOutputTokens: 100,
    pricing: { ...pricing, outputMicrosPerMillionTokens: -1 }
  }), /non-negative safe integer/);
});
