const TRUSTED_FAILOVER_ERRORS = new WeakSet();

export function isTrustedProviderFailureError(error) {
  return Boolean(error && typeof error === "object" && TRUSTED_FAILOVER_ERRORS.has(error));
}

const PROVIDERS = Object.freeze({
  openai: { endpoint: "https://api.openai.com/v1/chat/completions" },
  anthropic: { endpoint: "https://api.anthropic.com/v1/messages" },
  google: { endpoint: "https://generativelanguage.googleapis.com/v1beta/models/" },
  deepseek: { endpoint: "https://api.deepseek.com/chat/completions" },
  xai: { endpoint: "https://api.x.ai/v1/chat/completions" }
});

export class ProviderRequestError extends Error {
  constructor(category, status = null, retryAfterMs = null) {
    super("AI provider request failed (" + category + ").");
    this.name = "ProviderRequestError";
    this.category = category;
    this.status = status;
    this.retryAfterMs = Number.isFinite(retryAfterMs) && retryAfterMs >= 0 ? retryAfterMs : null;
  }
}

function retryAfterMilliseconds(value, now = Date.now()) {
  if (typeof value !== "string" || !value.trim()) return null;
  const trimmed = value.trim();
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const milliseconds = Math.ceil(Number(trimmed) * 1000);
    return Number.isSafeInteger(milliseconds) ? Math.min(milliseconds, 24 * 60 * 60 * 1000) : null;
  }
  const timestamp = Date.parse(trimmed);
  if (!Number.isFinite(timestamp)) return null;
  return Math.min(Math.max(0, timestamp - now), 24 * 60 * 60 * 1000);
}

function safeProviderErrorCode(data) {
  const candidates = [
    data?.error?.code, data?.error?.type, data?.error?.status,
    data?.code, data?.status
  ];
  return candidates.find(value => typeof value === "string" && value.length <= 96)?.toLowerCase() ?? "";
}

function classifyProviderFailure(status, data = null) {
  const code = safeProviderErrorCode(data);
  const quotaCodes = new Set([
    "insufficient_quota", "quota_exceeded", "resource_exhausted",
    "billing_hard_limit", "billing_hard_limit_reached",
    "usage_limit_reached", "credit_balance_exhausted"
  ]);
  const billingCodes = new Set([
    "billing_error", "payment_required", "payment_failed",
    "account_suspended", "insufficient_balance", "billing_not_active"
  ]);
  const authCodes = new Set([
    "invalid_api_key", "authentication_error", "unauthorized",
    "permission_denied", "forbidden", "invalid_credentials"
  ]);
  if (quotaCodes.has(code)) return "quota_exceeded";
  if (billingCodes.has(code)) return "billing_error";
  if (authCodes.has(code)) return "authentication";
  if (status === 401) return "authentication";
  if (status === 402) return "billing_error";
  if (status === 403) return "request_rejected";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "provider_unavailable";
  if (status >= 400) return "request_rejected";
  return "provider_error";
}

async function readSafeErrorMetadata(response) {
  try {
    if (typeof response.json !== "function") return null;
    const data = await response.json();
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;
    return data;
  } catch {
    return null;
  }
}

function validateInput(profile, request, credential) {
  if (!profile || !Object.hasOwn(PROVIDERS, profile.providerId)) throw new TypeError("Unsupported AI provider.");
  if (typeof profile.model !== "string" || !profile.model.trim() || profile.model.length > 128) throw new TypeError("Provider model is invalid.");
  if (typeof credential !== "string" || credential.length < 16 || credential.length > 4096 || /[\r\n]/.test(credential)) throw new TypeError("Provider credential is invalid.");
  if (!request || typeof request.prompt !== "string" || !request.prompt.trim() || request.prompt.length > 20000) throw new TypeError("Prompt is invalid.");
  if (request.systemPrompt !== undefined && (typeof request.systemPrompt !== "string" || !request.systemPrompt.trim() || request.systemPrompt.length > 16000)) throw new TypeError("System prompt is invalid.");
  if (!Number.isInteger(request.maxOutputTokens) || request.maxOutputTokens < 1 || request.maxOutputTokens > 8192) throw new TypeError("Output token limit is invalid.");
}

function usage(input, output, total) {
  const result = {};
  if (Number.isInteger(input) && input >= 0) result.inputTokens = input;
  if (Number.isInteger(output) && output >= 0) result.outputTokens = output;
  if (Number.isInteger(total) && total >= 0) result.totalTokens = total;
  return Object.keys(result).length ? Object.freeze(result) : null;
}

function readUsage(providerId, data) {
  if (providerId === "openai" || providerId === "deepseek" || providerId === "xai") {
    return usage(data.usage?.prompt_tokens, data.usage?.completion_tokens, data.usage?.total_tokens);
  }
  if (providerId === "anthropic") {
    return usage(data.usage?.input_tokens, data.usage?.output_tokens, null);
  }
  if (providerId === "google") {
    const m = data.usageMetadata ?? {};
    return usage(m.promptTokenCount, m.candidatesTokenCount, m.totalTokenCount);
  }
  return null;
}

function extractText(providerId, data) {
  let value;
  if (providerId === "openai" || providerId === "deepseek" || providerId === "xai") value = data.choices?.[0]?.message?.content;
  if (providerId === "anthropic") value = data.content?.filter(x => x.type === "text").map(x => x.text).join("\n");
  if (providerId === "google") value = data.candidates?.[0]?.content?.parts?.filter(x => typeof x.text === "string").map(x => x.text).join("");
  if (typeof value !== "string" || !value.trim()) throw new ProviderRequestError("invalid_response");
  return value;
}


export class AIProviderAdapter {
  constructor({ providerId, fetchImpl = globalThis.fetch }) {
    if (!Object.hasOwn(PROVIDERS, providerId)) throw new TypeError("Unsupported AI provider.");
    if (typeof fetchImpl !== "function") throw new TypeError("Fetch implementation is required.");
    this.providerId = providerId;
    this.fetchImpl = fetchImpl;
  }

  async generate(profile, request, credential, signal) {
    validateInput(profile, request, credential);
    if (profile.providerId !== this.providerId) throw new TypeError("Provider adapter mismatch.");
    const model = encodeURIComponent(profile.model);
    let url, headers = { "Content-Type": "application/json" }, body;

    if (this.providerId === "openai" || this.providerId === "deepseek" || this.providerId === "xai") {
      url = PROVIDERS[this.providerId].endpoint;
      headers.Authorization = "Bearer " + credential;
      body = { model: profile.model, messages: [...(request.systemPrompt ? [{ role: "system", content: request.systemPrompt }] : []), { role: "user", content: request.prompt }], max_tokens: request.maxOutputTokens, stream: false };
    } else if (this.providerId === "anthropic") {
      url = PROVIDERS.anthropic.endpoint;
      headers["x-api-key"] = credential;
      headers["anthropic-version"] = "2023-06-01";
      body = { model: profile.model, max_tokens: request.maxOutputTokens, ...(request.systemPrompt ? { system: request.systemPrompt } : {}), messages: [{ role: "user", content: request.prompt }] };
    } else {
      url = PROVIDERS.google.endpoint + model + ":generateContent";
      headers["x-goog-api-key"] = credential;
      body = { ...(request.systemPrompt ? { systemInstruction: { parts: [{ text: request.systemPrompt }] } } : {}), contents: [{ role: "user", parts: [{ text: request.prompt }] }], generationConfig: { maxOutputTokens: request.maxOutputTokens } };
    }

    let response;
    try {
      response = await this.fetchImpl(url, { method: "POST", headers, body: JSON.stringify(body), signal });
    } catch (error) {
      if (signal?.aborted) throw new ProviderRequestError("cancelled");
      throw new ProviderRequestError("network");
    }
    if (!response || typeof response.ok !== "boolean") throw new ProviderRequestError("invalid_response");
    if (!response.ok) {
      const metadata = await readSafeErrorMetadata(response);
      const retryAfter = response.headers?.get?.("retry-after") ?? response.headers?.get?.("Retry-After") ?? null;
      const category = classifyProviderFailure(response.status, metadata);
      const failure = new ProviderRequestError(
        category,
        response.status,
        retryAfterMilliseconds(retryAfter)
      );
      failure.providerId = this.providerId;
      if (category === "rate_limited" || category === "quota_exceeded") {
        TRUSTED_FAILOVER_ERRORS.add(failure);
      }
      throw failure;
    }
    let data;
    try { data = await response.json(); } catch { throw new ProviderRequestError("invalid_response", response.status); }
    const content = extractText(this.providerId, data);
    return Object.freeze({
      providerId: this.providerId,
      model: profile.model,
      content,
      usage: readUsage(this.providerId, data)
    });
  }
}

export function createDefaultProviderAdapters({ fetchImpl = globalThis.fetch } = {}) {
  return Object.freeze(Object.fromEntries(Object.keys(PROVIDERS).map(providerId => [
    providerId, new AIProviderAdapter({ providerId, fetchImpl })
  ])));
}
