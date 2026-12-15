const providers = Object.freeze({
  openai: { label: "OpenAI" },
  anthropic: { label: "Anthropic Claude" },
  google: { label: "Google Gemini" },
  deepseek: { label: "DeepSeek" },
  xai: { label: "Grok (xAI)" },
});
const states = new Set(["not_configured", "configured_unverified", "ready", "disabled", "error"]);
function requiredString(value, label, max = 160) {
  if (typeof value !== "string" || !value.trim() || value.length > max) throw new TypeError(label + " must be a non-empty string of at most " + max + " characters.");
  return value.trim();
}
export function listSupportedProviders() {
  return Object.entries(providers).map(([id, p]) => Object.freeze({ id, label: p.label, status: "not_configured" }));
}
// secretRef is an opaque server-side vault reference, never an API key.
export function createProviderProfile(input) {
  const providerId = requiredString(input.providerId, "providerId", 32);
  if (!Object.hasOwn(providers, providerId)) throw new TypeError("Unsupported AI provider.");
  return Object.freeze({
    id: requiredString(input.id, "id", 128),
    providerId,
    model: requiredString(input.model, "model", 128),
    secretRef: requiredString(input.secretRef, "secretRef", 256),
    status: "configured_unverified",
    enabled: input.enabled !== false,
    createdAt: new Date().toISOString(),
  });
}
export function updateProviderStatus(profile, nextStatus) {
  if (!states.has(nextStatus)) throw new TypeError("Unknown provider status.");
  if (nextStatus === "ready" && !["configured_unverified", "error"].includes(profile.status)) throw new Error("Only an unverified or errored profile can be verified.");
  if (nextStatus === "configured_unverified" && !profile.secretRef) throw new Error("A server-side secret reference is required.");
  return Object.freeze({ ...profile, status: nextStatus });
}
export function toPublicProviderProfile(profile) {
  return Object.freeze({
    id: profile.id, providerId: profile.providerId,
    providerLabel: providers[profile.providerId].label,
    model: profile.model, billingMode: profile.billingMode ?? "unknown", status: profile.status, enabled: profile.enabled,
  });
}
export function selectProviderProfile(profiles, profileId) {
  const profile = profiles.find((item) => item.id === profileId);
  if (!profile) throw new Error("Selected provider profile was not found.");
  if (!profile.enabled || profile.status !== "ready") throw new Error("Selected provider is not enabled and verified.");
  return profile;
}
export function createGenerationRequest(input) {
  if (typeof input.prompt !== "string" || !input.prompt.trim() || input.prompt.length > 20000) throw new TypeError("prompt must be non-empty and at most 20000 characters.");
  const maxOutputTokens = input.maxOutputTokens ?? 2048;
  const timeoutMs = input.timeoutMs ?? 60000;
  if (!Number.isInteger(maxOutputTokens) || maxOutputTokens < 1 || maxOutputTokens > 8192) throw new RangeError("maxOutputTokens must be an integer from 1 to 8192.");
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 120000) throw new RangeError("timeoutMs must be an integer from 1000 to 120000.");
  const systemPrompt = input.systemPrompt ?? null;
  if (systemPrompt !== null && (typeof systemPrompt !== "string" || !systemPrompt.trim() || systemPrompt.length > 16000)) throw new TypeError("systemPrompt must be non-empty and at most 16000 characters when provided.");
  return Object.freeze({ prompt: input.prompt.trim(), ...(systemPrompt ? { systemPrompt: systemPrompt.trim() } : {}), maxOutputTokens, timeoutMs });
}
export class AIProviderAdapter {
  async generate(_profile, _request, _signal) {
    throw new Error("AI provider adapter is not implemented.");
  }
}
