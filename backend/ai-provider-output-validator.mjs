const MAX_CONTENT_CHARS = 100000;
const USAGE_FIELDS = new Set(["inputTokens", "outputTokens", "totalTokens"]);

export class AIProviderOutputValidationError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "AIProviderOutputValidationError";
    this.category = "invalid_output";
    this.code = code;
  }
}

function fail(code, message) {
  throw new AIProviderOutputValidationError(code, message);
}

/**
 * Deterministic envelope validation only. A successful result does not prove
 * factual correctness, policy compliance, or that code changes are safe.
 */
export function validateAIProviderOutput(output, {
  expectedProviderId,
  expectedModel,
  credential = null,
  outputFormat = "text",
  maxContentChars = MAX_CONTENT_CHARS
} = {}) {
  if (!["openai", "anthropic", "google", "deepseek", "xai"].includes(expectedProviderId)) {
    fail("invalid_expected_provider", "Expected provider is not supported.");
  }
  if (typeof expectedModel !== "string" || !expectedModel.trim()) {
    fail("invalid_expected_model", "Expected model is required.");
  }
  if (!["text", "json"].includes(outputFormat)) {
    fail("unsupported_output_format", "Output format must be text or json.");
  }
  if (!Number.isInteger(maxContentChars) || maxContentChars < 1 || maxContentChars > MAX_CONTENT_CHARS) {
    fail("invalid_content_limit", "Output content limit is invalid.");
  }
  if (!output || typeof output !== "object" || Array.isArray(output)) {
    fail("invalid_envelope", "Provider output must be an object.");
  }
  if (output.providerId !== expectedProviderId) {
    fail("provider_mismatch", "Provider output identity does not match the selected provider.");
  }
  if (output.model !== expectedModel) {
    fail("model_mismatch", "Provider output model does not match the selected model.");
  }
  if (typeof output.content !== "string" || !output.content.trim()) {
    fail("empty_content", "Provider output content must be non-empty text.");
  }
  if (output.content.length > maxContentChars) {
    fail("content_too_large", "Provider output exceeds the configured character limit.");
  }
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(output.content)) {
    fail("invalid_control_character", "Provider output contains disallowed control characters.");
  }
  if (typeof credential === "string" && credential.length >= 16 && output.content.includes(credential)) {
    fail("credential_leak", "Provider output unexpectedly contains the credential supplied for this request.");
  }
  if (output.usage !== null && output.usage !== undefined) {
    if (typeof output.usage !== "object" || Array.isArray(output.usage)) {
      fail("invalid_usage", "Provider usage metadata must be an object or null.");
    }
    for (const [key, value] of Object.entries(output.usage)) {
      if (!USAGE_FIELDS.has(key) || !Number.isSafeInteger(value) || value < 0) {
        fail("invalid_usage", "Provider usage metadata contains an unsupported or invalid value.");
      }
    }
  }
  if (outputFormat === "json") {
    try {
      JSON.parse(output.content);
    } catch {
      fail("invalid_json", "Provider output was required to be valid JSON but was not.");
    }
  }
  return Object.freeze({
    providerId: expectedProviderId,
    model: expectedModel,
    content: output.content,
    usage: output.usage == null ? null : Object.freeze({ ...output.usage })
  });
}
