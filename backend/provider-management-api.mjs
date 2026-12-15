import { ProviderRequestError } from "./ai-provider-adapters.mjs";
import { ProviderSelectionError, selectProviderForMode, createManualSwitchNotice } from "./provider-usage-policy.mjs";
const PROVIDERS = new Set(["openai", "anthropic", "google", "deepseek", "xai"]);
const MAX_CREDENTIAL_LENGTH = 4096;

function principal(request) {
  const userId = request?.auth?.userId;
  if (typeof userId !== "string" || !userId.trim() || userId.length > 128) {
    const error = new Error("Authentication required."); error.statusCode = 401; throw error;
  }
  return userId;
}
function bodyObject(request) {
  if (!request?.body || typeof request.body !== "object" || Array.isArray(request.body)) {
    const error = new Error("A JSON object body is required."); error.statusCode = 400; throw error;
  }
  return request.body;
}
function safeError(error) {
  if (error?.statusCode === 401) return { status: 401, body: { error: "unauthorized" } };
  if (error?.statusCode === 404) return { status: 404, body: { error: "not_found" } };
  if (error?.statusCode === 403) return { status: 403, body: { error: "forbidden" } };
  if (error?.code === "provider_not_ready") return { status: 409, body: { error: "provider_not_ready" } };
  if (error instanceof ProviderSelectionError) return { status: 409, body: { error: error.code } };
  if (error instanceof ProviderRequestError) return { status: error.category === "rate_limited" ? 429 : error.category === "authentication" ? 422 : 503, body: { error: error.category } };
  if (error instanceof TypeError || error instanceof RangeError || error?.statusCode === 400) return { status: 400, body: { error: "invalid_request" } };
  return { status: 500, body: { error: "request_failed" } };
}
function publicResult(profile) {
  return Object.freeze({ id: profile.id, providerId: profile.providerId, model: profile.model, billingMode: profile.billingMode ?? "unknown", status: profile.status, enabled: profile.enabled, createdAt: profile.createdAt, updatedAt: profile.updatedAt });
}
async function execute(operation) { try { return await operation(); } catch (error) { return safeError(error); } }

export function createProviderManagementApi({ credentialService, profileStore, gateway, authorizePaidUsage = null }) {
  if (!credentialService || !profileStore || !gateway) throw new TypeError("Credential service, profile store, and provider gateway are required.");
  if (authorizePaidUsage !== null && typeof authorizePaidUsage !== "function") throw new TypeError("Paid usage authorization must be a trusted server-side function.");
  return Object.freeze({
    list: request => execute(async () => {
      const userId = principal(request);
      return { status: 200, body: { providers: await credentialService.listPublic({ userId }) } };
    }),
    add: request => execute(async () => {
      const userId = principal(request), body = bodyObject(request);
      if (!PROVIDERS.has(body.providerId)) throw new TypeError("Unsupported provider.");
      if (typeof body.credential !== "string" || body.credential.length > MAX_CREDENTIAL_LENGTH) throw new TypeError("Credential is invalid.");
      // A profile may be created before a model is chosen. It remains unverified
      // until a model is selected from the provider's authenticated live catalog.
      const model = body.model === undefined ? "pending-selection" : body.model;
      const billingMode = body.billingMode ?? "unknown";
      const profile = await credentialService.add({ userId, providerId: body.providerId, model, credential: body.credential, billingMode });
      return { status: 201, body: { provider: publicResult(profile) } };
    }),
    replace: request => execute(async () => {
      const userId = principal(request), body = bodyObject(request), profileId = request?.params?.profileId;
      if (typeof body.credential !== "string" || body.credential.length > MAX_CREDENTIAL_LENGTH) throw new TypeError("Credential is invalid.");
      const existing = await profileStore.get(userId, profileId);
      if (!existing) { const error = new Error("Not found."); error.statusCode = 404; throw error; }
      const profile = await credentialService.replace({ userId, profileId, credential: body.credential });
      return { status: 200, body: { provider: publicResult(profile), oldSecretCleanupPending: profile.oldSecretCleanupPending } };
    }),
    setBillingMode: request => execute(async () => {
      const userId = principal(request), body = bodyObject(request), profileId = request?.params?.profileId;
      if (!["unknown", "free_tier", "paid"].includes(body.billingMode)) throw new TypeError("Billing mode is invalid.");
      const existing = await profileStore.get(userId, profileId);
      if (!existing) { const error = new Error("Not found."); error.statusCode = 404; throw error; }
      const updated = { ...existing, billingMode: body.billingMode, updatedAt: new Date().toISOString() };
      await profileStore.save(userId, updated);
      return { status: 200, body: { provider: publicResult(updated) } };
    }),
    remove: request => execute(async () => {
      const userId = principal(request);
      const result = await credentialService.remove({ userId, profileId: request?.params?.profileId });
      if (!result.removed) return { status: 404, body: { error: "not_found" } };
      return { status: 200, body: { removed: true } };
    }),
    generate: request => execute(async () => {
      const userId = principal(request), body = bodyObject(request), profiles = await profileStore.list(userId);
      const mode = body.mode;
      const selected = selectProviderForMode({ mode, profileId: body.profileId, profiles });
      if (mode === "free" && body.acknowledgedFreeTierRisk !== true) {
        throw new TypeError("Acknowledge that free-tier usage may still incur provider charges.");
      }
      if (mode === "paid") {
        if (body.acknowledgedPaidUsage !== true) throw new TypeError("Explicit paid-usage acknowledgement is required.");
        let authorized = false;
        try {
          authorized = typeof authorizePaidUsage === "function" &&
            await authorizePaidUsage({ userId, profileId: selected.id, providerId: selected.providerId }) === true;
        } catch {}
        if (!authorized) throw Object.assign(new Error("Paid provider requests require trusted server-side adult approval."), { statusCode: 403 });
      }
      if (selected && (!selected.enabled || selected.status !== "ready")) {
        const error = new Error("Provider is not ready."); error.code = "provider_not_ready"; throw error;
      }
      try {
        const result = await gateway.generate({ userId, profiles, profileId: selected.id, prompt: body.prompt, maxOutputTokens: body.maxOutputTokens, timeoutMs: body.timeoutMs });
        return { status: 200, body: { providerId: result.providerId, model: result.model, content: result.content, usage: result.usage } };
      } catch (error) {
        const notice = createManualSwitchNotice({ error, mode, profiles, failedProfileId: selected.id });
        if (notice) return { status: error.category === "rate_limited" || error.category === "quota_exceeded" ? 429 : 503, body: notice };
        throw error;
      }
    })
  });
}
