import * as openidClient from "openid-client";

const invalid = () => new Error("OIDC provider configuration or authorization response is invalid.");
const safeHttpsUrl = value => {
  let parsed;
  try { parsed = new URL(value); } catch { throw invalid(); }
  if (parsed.protocol !== "https:" || !parsed.hostname || parsed.username || parsed.password || parsed.hash) throw invalid();
  return parsed;
};

function createBoundedFetch({ fetchImpl, timeoutMs, maxResponseBytes }) {
  return async (input, init = {}) => {
    const controller = new AbortController();
    const abortFromCaller = () => controller.abort(init.signal?.reason);
    if (init.signal?.aborted) abortFromCaller();
    else init.signal?.addEventListener("abort", abortFromCaller, { once: true });
    const timeout = setTimeout(() => controller.abort(new Error("OIDC upstream request timed out.")), timeoutMs);
    try {
      const response = await fetchImpl(input, { ...init, signal: controller.signal });
      const declaredLength = response.headers.get("content-length");
      if (declaredLength && /^\d+$/.test(declaredLength) && Number(declaredLength) > maxResponseBytes) {
        await response.body?.cancel().catch(() => {});
        throw new Error("OIDC upstream response exceeded the configured size limit.");
      }
      if (response.body) {
        const reader = response.clone().body.getReader();
        let size = 0;
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > maxResponseBytes) {
              await reader.cancel().catch(() => {});
              throw new Error("OIDC upstream response exceeded the configured size limit.");
            }
          }
        } finally {
          try { reader.releaseLock(); } catch {}
        }
      }
      return response;
    } finally {
      clearTimeout(timeout);
      init.signal?.removeEventListener("abort", abortFromCaller);
    }
  };
}

/**
 * Creates a discovered, bounded OIDC client adapter. Discovery happens once at
 * bootstrap. The returned callbacks are safe to inject into createOidcLoginFlow.
 */
export async function createOpenIdClientAdapter({
  issuer,
  clientId,
  clientSecret,
  redirectUri,
  fetchImpl = globalThis.fetch,
  timeoutMs = 5000,
  maxResponseBytes = 1024 * 1024,
  client = openidClient
} = {}) {
  const issuerUrl = safeHttpsUrl(issuer);
  const redirectUrl = safeHttpsUrl(redirectUri);
  if (typeof clientId !== "string" || !clientId.trim() || clientId.length > 512 ||
      typeof clientSecret !== "string" || clientSecret.length < 16 || clientSecret.length > 4096 ||
      typeof fetchImpl !== "function" ||
      !Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 15000 ||
      !Number.isInteger(maxResponseBytes) || maxResponseBytes < 16384 || maxResponseBytes > 4 * 1024 * 1024) {
    throw new TypeError("OIDC client adapter configuration is invalid.");
  }
  const requiredApi = ["discovery", "ClientSecretBasic", "buildAuthorizationUrl", "authorizationCodeGrant", "enableNonRepudiationChecks"];
  for (const name of requiredApi) if (typeof client?.[name] !== "function") throw new TypeError("Maintained openid-client API is incomplete.");
  if (typeof client.customFetch !== "symbol") throw new TypeError("Maintained openid-client customFetch symbol is unavailable.");

  const customFetch = createBoundedFetch({ fetchImpl, timeoutMs, maxResponseBytes });
  let configuration;
  try {
    configuration = await client.discovery(
      issuerUrl,
      clientId,
      { client_secret: clientSecret },
      client.ClientSecretBasic(),
      { [client.customFetch]: customFetch }
    );
  } catch {
    throw new Error("OIDC provider discovery failed.");
  }

  try { client.enableNonRepudiationChecks(configuration); }
  catch { throw invalid(); }

  const metadata = configuration?.serverMetadata?.();
  if (!metadata || metadata.issuer !== issuerUrl.href) throw invalid();
  for (const endpoint of [metadata.authorization_endpoint, metadata.token_endpoint, metadata.jwks_uri]) {
    if (endpoint !== undefined) safeHttpsUrl(endpoint);
  }
  if (!metadata.authorization_endpoint || !metadata.token_endpoint || !metadata.jwks_uri) throw invalid();

  function buildAuthorizationUrl(parameters) {
    if (!parameters || typeof parameters !== "object" || Array.isArray(parameters)) throw invalid();
    const url = client.buildAuthorizationUrl(configuration, parameters);
    if (!(url instanceof URL) || url.origin !== new URL(metadata.authorization_endpoint).origin) throw invalid();
    return url.href;
  }

  async function completeAuthorizationCode(input = {}) {
    if (input.issuer !== issuerUrl.href || input.clientId !== clientId || input.redirectUri !== redirectUrl.href ||
        typeof input.codeVerifier !== "string" || input.codeVerifier.length < 32 || input.codeVerifier.length > 256 ||
        typeof input.expectedState !== "string" || input.expectedState.length < 32 ||
        typeof input.expectedNonce !== "string" || input.expectedNonce.length < 32) throw invalid();
    const currentUrl = safeHttpsUrl(input.currentUrl);
    if (currentUrl.origin !== redirectUrl.origin || currentUrl.pathname !== redirectUrl.pathname ||
        currentUrl.searchParams.getAll("code").length !== 1 ||
        currentUrl.searchParams.getAll("state").length !== 1 ||
        currentUrl.searchParams.get("state") !== input.expectedState) throw invalid();
    let tokens;
    try {
      tokens = await client.authorizationCodeGrant(configuration, currentUrl, {
        pkceCodeVerifier: input.codeVerifier,
        expectedState: input.expectedState,
        expectedNonce: input.expectedNonce,
        idTokenExpected: true
      });
    } catch {
      throw new Error("OIDC authorization-code validation failed.");
    }
    if (!tokens || typeof tokens.claims !== "function") throw invalid();
    const claims = tokens.claims();
    if (!claims || typeof claims !== "object" || Array.isArray(claims)) throw invalid();
    return claims;
  }

  return Object.freeze({
    buildAuthorizationUrl,
    completeAuthorizationCode,
    metadata: Object.freeze({
      issuer: issuerUrl.href,
      authorizationEndpoint: metadata.authorization_endpoint,
      tokenEndpoint: metadata.token_endpoint,
      jwksUri: metadata.jwks_uri
    })
  });
}
