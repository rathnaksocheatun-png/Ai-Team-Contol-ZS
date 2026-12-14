import { ModelCatalogError } from "./ai-provider-model-catalog.mjs";
const PROVIDERS = new Set(["openai", "anthropic", "google", "deepseek", "xai"]);
function principal(request) {
  const userId = request?.auth?.userId;
  if (typeof userId !== "string" || !userId.trim() || userId.length > 128) {
    const error = new Error("Authentication required."); error.statusCode = 401; throw error;
  }
  return userId;
}
function safeError(error) {
  if (error?.statusCode === 401) return { status: 401, body: { error: "unauthorized" } };
  if (error?.statusCode === 404) return { status: 404, body: { error: "not_found" } };
  if (error instanceof TypeError || error instanceof RangeError) return { status: 400, body: { error: "invalid_request" } };
  if (error instanceof ModelCatalogError) {
    const status = error.category === "authentication" ? 422 : error.category === "rate_limited" ? 429 : error.category === "timeout" ? 504 : 503;
    return { status, body: { error: "provider_check_failed", reason: error.category } };
  }
  return { status: 500, body: { error: "request_failed" } };
}
async function execute(fn) { try { return await fn(); } catch (error) { return safeError(error); } }
export function createProviderVerificationApi({ profileStore, vault, modelCatalog }) {
  if (!profileStore || !vault || !modelCatalog) throw new TypeError("Profile store, vault, and model catalog are required.");
  async function ownedProfile(request) {
    const userId = principal(request);
    const profileId = request?.params?.profileId;
    if (typeof profileId !== "string" || !profileId.trim()) throw new TypeError("Profile ID is required.");
    const profile = await profileStore.get(userId, profileId);
    if (!profile) { const error = new Error("Not found."); error.statusCode = 404; throw error; }
    return { userId, profile };
  }
  async function credentialFor(userId, profile) {
    return vault.get({ userId, providerId: profile.providerId, secretRef: profile.secretRef });
  }
  return Object.freeze({
    verify: request => execute(async () => {
      const { userId, profile } = await ownedProfile(request);
      if (!PROVIDERS.has(profile.providerId)) throw new TypeError("Unsupported provider.");
      const credential = await credentialFor(userId, profile);
      const result = await modelCatalog.verify(profile.providerId, credential, profile.model);
      const updated = { ...profile, status: result.verified ? "ready" : "error", enabled: result.verified, updatedAt: new Date().toISOString() };
      await profileStore.save(userId, updated);
      return { status: result.verified ? 200 : 422, body: { verified: result.verified, status: updated.status, reason: result.reason, availableModels: result.models } };
    }),
    listModels: request => execute(async () => {
      const { userId, profile } = await ownedProfile(request);
      const credential = await credentialFor(userId, profile);
      const models = await modelCatalog.listModels(profile.providerId, credential);
      return { status: 200, body: { providerId: profile.providerId, models } };
    }),
    selectModel: request => execute(async () => {
      const { userId, profile } = await ownedProfile(request);
      const model = request?.body?.model;
      if (typeof model !== "string" || !model.trim() || model.length > 128) throw new TypeError("Model is invalid.");
      const credential = await credentialFor(userId, profile);
      const models = await modelCatalog.listModels(profile.providerId, credential);
      if (!models.includes(model)) return { status: 422, body: { error: "model_unavailable" } };
      const updated = { ...profile, model, status: "ready", enabled: true, updatedAt: new Date().toISOString() };
      await profileStore.save(userId, updated);
      return { status: 200, body: { providerId: updated.providerId, model: updated.model, status: updated.status, enabled: updated.enabled } };
    })
  });
}
