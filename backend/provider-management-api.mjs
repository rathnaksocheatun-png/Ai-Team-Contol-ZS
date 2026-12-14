const PROVIDERS = new Set(["openai", "anthropic", "google", "deepseek"]);
const MAX_CREDENTIAL_LENGTH = 4096;

function principal(request) {
  const userId = request?.auth?.userId;
  if (typeof userId !== "string" || !userId.trim() || userId.length > 128) {
    const error = new Error("Authentication required.");
    error.statusCode = 401;
    throw error;
  }
  return userId;
}

function bodyObject(request) {
  if (!request?.body || typeof request.body !== "object" || Array.isArray(request.body)) {
    const error = new Error("A JSON object body is required.");
    error.statusCode = 400;
    throw error;
  }
  return request.body;
}

function safeError(error) {
  if (error?.statusCode === 401) return { status: 401, body: { error: "unauthorized" } };
  if (error?.statusCode === 404) return { status: 404, body: { error: "not_found" } };
  if (error?.code === "provider_not_ready") return { status: 409, body: { error: "provider_not_ready" } };
  if (error instanceof TypeError || error instanceof RangeError || error?.statusCode === 400) {
    return { status: 400, body: { error: "invalid_request" } };
  }
  return { status: 500, body: { error: "request_failed" } };
}

function publicResult(profile) {
  return Object.freeze({
    id: profile.id,
    providerId: profile.providerId,
    model: profile.model,
    status: profile.status,
    enabled: profile.enabled,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt
  });
}

async function execute(operation) {
  try { return await operation(); }
  catch (error) { return safeError(error); }
}

export function createProviderManagementApi({ credentialService, profileStore, gateway }) {
  if (!credentialService || !profileStore || !gateway) {
    throw new TypeError("Credential service, profile store, and provider gateway are required.");
  }

  return Object.freeze({
    list: (request) => execute(async () => {
      const userId = principal(request);
      return { status: 200, body: { providers: await credentialService.listPublic({ userId }) } };
    }),

    add: (request) => execute(async () => {
      const userId = principal(request);
      const body = bodyObject(request);
      if (!PROVIDERS.has(body.providerId)) throw new TypeError("Unsupported provider.");
      if (typeof body.credential !== "string" || body.credential.length > MAX_CREDENTIAL_LENGTH) {
        throw new TypeError("Credential is invalid.");
      }
      const profile = await credentialService.add({
        userId, providerId: body.providerId, model: body.model, credential: body.credential
      });
      return { status: 201, body: { provider: publicResult(profile) } };
    }),

    replace: (request) => execute(async () => {
      const userId = principal(request);
      const body = bodyObject(request);
      if (typeof body.credential !== "string" || body.credential.length > MAX_CREDENTIAL_LENGTH) {
        throw new TypeError("Credential is invalid.");
      }
      const profileId = request?.params?.profileId;
      const existing = await profileStore.get(userId, profileId);
      if (!existing) { const error = new Error("Not found."); error.statusCode = 404; throw error; }
      const profile = await credentialService.replace({
        userId, profileId, credential: body.credential
      });
      return { status: 200, body: { provider: publicResult(profile), oldSecretCleanupPending: profile.oldSecretCleanupPending } };
    }),

    remove: (request) => execute(async () => {
      const userId = principal(request);
      const result = await credentialService.remove({ userId, profileId: request?.params?.profileId });
      if (!result.removed) return { status: 404, body: { error: "not_found" } };
      return { status: 200, body: { removed: true } };
    }),

    generate: (request) => execute(async () => {
      const userId = principal(request);
      const body = bodyObject(request);
      const profiles = await profileStore.list(userId);
      const selected = profiles.find((profile) => profile.id === body.profileId);
      if (selected && (!selected.enabled || selected.status !== "ready")) {
        const error = new Error("Provider is not ready."); error.code = "provider_not_ready"; throw error;
      }
      const result = await gateway.generate({
        userId,
        profiles,
        profileId: body.profileId,
        prompt: body.prompt,
        maxOutputTokens: body.maxOutputTokens,
        timeoutMs: body.timeoutMs
      });
      return { status: 200, body: { providerId: result.providerId, model: result.model, content: result.content, usage: result.usage } };
    })
  });
}
