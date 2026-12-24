const PROVIDERS = new Set(["openai", "anthropic", "google", "deepseek", "xai"]);
const MICROS_PER_MILLION = 1_000_000;
const MAX_RATE = 1_000_000_000_000;

function assertProvider(providerId) {
  if (!PROVIDERS.has(providerId)) throw new TypeError("Unsupported provider.");
}
function assertRate(value, name) {
  if (!Number.isSafeInteger(value) || value < 0 || value > MAX_RATE) {
    throw new TypeError(name + " must be a non-negative safe integer in micro-USD per million tokens.");
  }
}
function safeCost(numerator) {
  const value = (numerator + BigInt(MICROS_PER_MILLION - 1)) / BigInt(MICROS_PER_MILLION);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError("Estimated provider cost exceeds the supported accounting range.");
  return Number(value);
}

export function parseProviderPricingConfig(input) {
  let value = input;
  if (typeof input === "string") {
    try { value = JSON.parse(input); }
    catch { throw new TypeError("AI_PROVIDER_PRICING_JSON must contain valid JSON."); }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError("Provider pricing configuration must be a JSON object.");
  }
  const result = Object.create(null);
  for (const [providerId, config] of Object.entries(value)) {
    assertProvider(providerId);
    if (!config || typeof config !== "object" || Array.isArray(config) ||
        typeof config.model !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(config.model)) {
      throw new TypeError("Each provider pricing entry requires an exact model identifier.");
    }
    assertRate(config.inputMicrosPerMillionTokens, providerId + ".inputMicrosPerMillionTokens");
    assertRate(config.outputMicrosPerMillionTokens, providerId + ".outputMicrosPerMillionTokens");
    result[providerId] = Object.freeze({
      model: config.model,
      inputMicrosPerMillionTokens: config.inputMicrosPerMillionTokens,
      outputMicrosPerMillionTokens: config.outputMicrosPerMillionTokens
    });
  }
  return Object.freeze(result);
}

export const MAX_MONTHLY_BUDGET_MICROS = 1_000_000;

export function parseMonthlyBudgetMicros(input, { maxMicros = MAX_MONTHLY_BUDGET_MICROS } = {}) {
  const value = typeof input === "string" && /^\d+$/.test(input) ? Number(input) : input;
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new TypeError("AI_MONTHLY_BUDGET_MICROS must be a non-negative integer.");
  }
  if (!Number.isSafeInteger(maxMicros) || maxMicros < 0 || maxMicros > MAX_MONTHLY_BUDGET_MICROS) {
    throw new TypeError("maxMicros cannot exceed the $1.00 monthly aggregate budget ceiling.");
  }
  if (value > maxMicros) {
    throw new RangeError("AI_MONTHLY_BUDGET_MICROS cannot exceed the $1.00 (1000000 micro-USD) monthly aggregate ceiling.");
  }
  return value;
}

export function estimateMaximumProviderCost({ providerId, model, promptBytes, maxOutputTokens, pricing }) {
  assertProvider(providerId);
  if (!pricing || pricing.model !== model) throw new Error("No trusted pricing is configured for the selected provider model.");
  if (!Number.isSafeInteger(promptBytes) || promptBytes < 1 || promptBytes > 16 * 1024) {
    throw new TypeError("Prompt byte length must be between 1 and 16 KiB.");
  }
  if (!Number.isSafeInteger(maxOutputTokens) || maxOutputTokens < 1 || maxOutputTokens > 8192) {
    throw new TypeError("Maximum output tokens must be between 1 and 8192.");
  }
  assertRate(pricing.inputMicrosPerMillionTokens, providerId + ".inputMicrosPerMillionTokens");
  assertRate(pricing.outputMicrosPerMillionTokens, providerId + ".outputMicrosPerMillionTokens");
  // UTF-8 byte count is a deliberately conservative upper bound for input tokens.
  const numerator = BigInt(promptBytes) * BigInt(pricing.inputMicrosPerMillionTokens) +
    BigInt(maxOutputTokens) * BigInt(pricing.outputMicrosPerMillionTokens);
  return Math.max(1, safeCost(numerator));
}

export function calculateProviderUsageCost({ usage, pricing }) {
  if (!usage || !Number.isSafeInteger(usage.inputTokens) || usage.inputTokens < 0 ||
      !Number.isSafeInteger(usage.outputTokens) || usage.outputTokens < 0 ||
      !pricing) return null;
  try {
    assertRate(pricing.inputMicrosPerMillionTokens, "inputMicrosPerMillionTokens");
    assertRate(pricing.outputMicrosPerMillionTokens, "outputMicrosPerMillionTokens");
  } catch { return null; }
  const numerator = BigInt(usage.inputTokens) * BigInt(pricing.inputMicrosPerMillionTokens) +
    BigInt(usage.outputTokens) * BigInt(pricing.outputMicrosPerMillionTokens);
  return safeCost(numerator);
}
