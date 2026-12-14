const PROVIDERS = Object.freeze({
  openai: { endpoint: "https://api.openai.com/v1/chat/completions" },
  anthropic: { endpoint: "https://api.anthropic.com/v1/messages" },
  google: { endpoint: "https://generativelanguage.googleapis.com/v1beta/models/" },
  deepseek: { endpoint: "https://api.deepseek.com/chat/completions" },
  xai: { endpoint: "https://api.x.ai/v1/chat/completions" }
});

export class ProviderRequestError extends Error {
  constructor(category, status = null) {
    super("AI provider request failed (" + category + ").");
    this.name = "ProviderRequestError";
    this.category = category;
    this.status = status;
  }
}

function validateInput(profile, request, credential) {
  if (!profile || !Object.hasOwn(PROVIDERS, profile.providerId)) throw new TypeError("Unsupported AI provider.");
  if (typeof profile.model !== "string" || !profile.model.trim() || profile.model.length > 128) throw new TypeError("Provider model is invalid.");
  if (typeof credential !== "string" || credential.length < 16 || credential.length > 4096 || /[\r\n]/.test(credential)) throw new TypeError("Provider credential is invalid.");
  if (!request || typeof request.prompt !== "string" || !request.prompt.trim() || request.prompt.length > 20000) throw new TypeError("Prompt is invalid.");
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

function categoryForStatus(status) {
  if (status === 401 || status === 403) return "authentication";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "provider_unavailable";
  if (status >= 400) return "request_rejected";
  return "provider_error";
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
      body = { model: profile.model, messages: [{ role: "user", content: request.prompt }], max_tokens: request.maxOutputTokens, stream: false };
    } else if (this.providerId === "anthropic") {
      url = PROVIDERS.anthropic.endpoint;
      headers["x-api-key"] = credential;
      headers["anthropic-version"] = "2023-06-01";
      body = { model: profile.model, max_tokens: request.maxOutputTokens, messages: [{ role: "user", content: request.prompt }] };
    } else {
      url = PROVIDERS.google.endpoint + model + ":generateContent";
      headers["x-goog-api-key"] = credential;
      body = { contents: [{ role: "user", parts: [{ text: request.prompt }] }], generationConfig: { maxOutputTokens: request.maxOutputTokens } };
    }

    let response;
    try {
      response = await this.fetchImpl(url, { method: "POST", headers, body: JSON.stringify(body), signal });
    } catch (error) {
      if (signal?.aborted) throw new ProviderRequestError("cancelled");
      throw new ProviderRequestError("network");
    }
    if (!response || typeof response.ok !== "boolean") throw new ProviderRequestError("invalid_response");
    if (!response.ok) throw new ProviderRequestError(categoryForStatus(response.status), response.status);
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
