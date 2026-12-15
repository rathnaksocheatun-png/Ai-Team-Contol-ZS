const PROVIDERS = Object.freeze({
  openai: { url: "https://api.openai.com/v1/models", headers: key => ({ Authorization: "Bearer " + key }) },
  anthropic: { url: "https://api.anthropic.com/v1/models", headers: key => ({ "x-api-key": key, "anthropic-version": "2023-06-01" }) },
  google: { url: "https://generativelanguage.googleapis.com/v1beta/models", headers: key => ({ "x-goog-api-key": key }) },
  deepseek: { url: "https://api.deepseek.com/models", headers: key => ({ Authorization: "Bearer " + key }) },
  xai: { url: "https://api.x.ai/v1/models", headers: key => ({ Authorization: "Bearer " + key }) }
});
const MAX_MODELS = 100;
export class ModelCatalogError extends Error {
  constructor(category, status = null) {
    super("Provider model catalog check failed (" + category + ").");
    this.name = "ModelCatalogError";
    this.category = category;
    this.status = status;
  }
}
function modelIds(providerId, data) {
  let rows;
  if (providerId === "google") rows = data.models;
  else rows = data.data;
  if (!Array.isArray(rows)) throw new ModelCatalogError("invalid_response");
  const ids = rows.map(row => {
    const value = providerId === "google" ? row?.name : row?.id;
    if (typeof value !== "string") return null;
    return providerId === "google" ? value.replace(/^models\//, "") : value;
  }).filter(value => value && /^[A-Za-z0-9._:-]{1,128}$/.test(value));
  return [...new Set(ids)].sort().slice(0, MAX_MODELS);
}
function statusCategory(status) {
  if (status === 401 || status === 403) return "authentication";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "provider_unavailable";
  return "request_rejected";
}
export class AIProviderModelCatalog {
  constructor({ fetchImpl = globalThis.fetch, timeoutMs = 12000 } = {}) {
    if (typeof fetchImpl !== "function") throw new TypeError("Fetch implementation is required.");
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 30000) throw new RangeError("Invalid catalog timeout.");
    this.fetchImpl = fetchImpl;
    this.timeoutMs = timeoutMs;
  }
  async listModels(providerId, credential) {
    const config = PROVIDERS[providerId];
    if (!config) throw new TypeError("Unsupported provider.");
    if (typeof credential !== "string" || credential.length < 16 || credential.length > 4096 || /[\r\n]/.test(credential)) throw new TypeError("Credential format is invalid.");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      let response;
      try {
        response = await this.fetchImpl(config.url, {
          method: "GET",
          headers: { Accept: "application/json", ...config.headers(credential) },
          signal: controller.signal
        });
      } catch {
        throw new ModelCatalogError(controller.signal.aborted ? "timeout" : "network");
      }
      if (!response || typeof response.ok !== "boolean") throw new ModelCatalogError("invalid_response");
      if (!response.ok) throw new ModelCatalogError(statusCategory(response.status), response.status);
      let data;
      try { data = await response.json(); } catch { throw new ModelCatalogError("invalid_response"); }
      return Object.freeze(modelIds(providerId, data));
    } finally {
      clearTimeout(timer);
    }
  }
  async verify(providerId, credential, selectedModel) {
    const models = await this.listModels(providerId, credential);
    const verified = models.includes(selectedModel);
    return Object.freeze({ verified, models, reason: verified ? "verified" : "model_unavailable" });
  }
}
