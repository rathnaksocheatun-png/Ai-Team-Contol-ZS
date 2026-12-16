import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
const b64url = bytes => Buffer.from(bytes).toString("base64url");
const digest = value => createHash("sha256").update(value, "utf8").digest("hex");
const invalid = () => Object.assign(new Error("Login request is invalid or expired."), { code: "unauthorized" });
const safeUrl = (value, name) => {
  let url;
  try { url = new URL(value); } catch { throw new TypeError(name + " must be a valid HTTPS URL."); }
  if (url.protocol !== "https:" || url.username || url.password || url.hash) throw new TypeError(name + " must be a safe HTTPS URL.");
  return url;
};
function sameSecret(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const left = Buffer.from(a), right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
export function createOidcLoginFlow({
  issuer, clientId, redirectUri, transactionStore,
  buildAuthorizationUrl, completeAuthorizationCode, authorizeIdentity, sessionService, writeSessionCookie,
  clearSessionCookie, readSessionToken, revokeSession, readLoginStateCookie,
  writeLoginStateCookie, clearLoginStateCookie, verifySession,
  now = () => Date.now(), transactionTtlMs = 5 * 60 * 1000,
  maxIdTokenAgeSeconds = 600
}) {
  const issuerUrl = safeUrl(issuer, "OIDC issuer");
  const callbackUrl = safeUrl(redirectUri, "OIDC redirect URI");
  if (typeof clientId !== "string" || !clientId.trim() || clientId.length > 512) throw new TypeError("OIDC client ID is required.");
  if (!transactionStore || typeof transactionStore.put !== "function" || typeof transactionStore.consume !== "function") throw new TypeError("Atomic durable login transaction storage is required.");
  const requiredFns = { buildAuthorizationUrl, completeAuthorizationCode, authorizeIdentity, writeSessionCookie, clearSessionCookie, readSessionToken, revokeSession, readLoginStateCookie, writeLoginStateCookie, clearLoginStateCookie, verifySession };
  for (const [name, fn] of Object.entries(requiredFns)) if (typeof fn !== "function") throw new TypeError(name + " adapter is required.");
  if (!sessionService || typeof sessionService.issue !== "function") throw new TypeError("sessionService.issue adapter is required.");
  if (!Number.isInteger(transactionTtlMs) || transactionTtlMs < 60000 || transactionTtlMs > 600000) throw new RangeError("Login transaction lifetime is invalid.");
  if (!Number.isInteger(maxIdTokenAgeSeconds) || maxIdTokenAgeSeconds < 60 || maxIdTokenAgeSeconds > 1800) throw new RangeError("ID-token age limit is invalid.");

  async function beginLogin({ response } = {}) {
    const state = b64url(randomBytes(32)), nonce = b64url(randomBytes(32)), verifier = b64url(randomBytes(32));
    const challenge = b64url(createHash("sha256").update(verifier).digest());
    let createdAt;
    try { createdAt = now(); } catch { throw new Error("Clock unavailable."); }
    if (!Number.isFinite(createdAt)) throw new Error("Clock unavailable.");
    const stateHash = digest(state);
    try {
      await transactionStore.put({ stateHash, nonce, codeVerifier: verifier, createdAt, expiresAt: createdAt + transactionTtlMs, issuer: issuerUrl.href });
    } catch {
      // Storage adapter diagnostics may contain infrastructure details; do not expose them.
      throw Object.assign(new Error("Login request could not be completed."), { code: "unavailable" });
    }
    try {
      writeLoginStateCookie(response, state);
      const redirect = buildAuthorizationUrl({
        redirect_uri: callbackUrl.href,
        scope: "openid profile email",
        state,
        nonce,
        code_challenge: challenge,
        code_challenge_method: "S256"
      });
      const redirectUrl = redirect instanceof URL ? redirect.href : redirect;
      const parsedRedirect = safeUrl(redirectUrl, "OIDC authorization URL");
      if (!parsedRedirect.searchParams.has("client_id") || parsedRedirect.searchParams.get("response_type") !== "code" ||
          parsedRedirect.searchParams.get("state") !== state || parsedRedirect.searchParams.get("nonce") !== nonce) throw invalid();
      return Object.freeze({ redirectUrl: parsedRedirect.href });
    } catch (error) {
      // Roll back the one-time transaction and browser cookie if login setup cannot finish.
      try { await transactionStore.consume({ stateHash }); } catch {}
      try { clearLoginStateCookie(response); } catch {}
      throw error;
    }
  }

  async function completeLogin({ state, code, request, response }) {
    let browserState, readError;
    try {
      browserState = readLoginStateCookie(request);
    } catch (error) {
      readError = error;
    }
    try {
      // Always attempt cleanup; a cleanup failure must not hide an earlier read failure.
      clearLoginStateCookie(response);
    } catch (error) {
      if (!readError) throw error;
    }
    if (readError) throw readError;
    if (!sameSecret(state, browserState) || typeof state !== "string" || state.length < 32 || state.length > 256 ||
        typeof code !== "string" || !code.trim() || code.length > 4096) throw invalid();
    let transaction;
    try {
      transaction = await transactionStore.consume({ stateHash: digest(state) });
    } catch {
      // Storage adapter diagnostics may contain infrastructure details; expose only a
      // stable availability error while failing closed before token exchange or issuance.
      throw Object.assign(new Error("Login request could not be completed."), { code: "unavailable" });
    }
    let current;
    try { current = now(); } catch { throw invalid(); }
    if (!transaction || transaction.issuer !== issuerUrl.href || !Number.isFinite(current) ||
        transaction.expiresAt <= current || transaction.createdAt > current + 30000 ||
        typeof transaction.nonce !== "string" || typeof transaction.codeVerifier !== "string") throw invalid();
    // One trusted adapter owns the complete authorization-code grant and ID-token
    // validation. It must return claims only from the maintained library's validated
    // token response; raw ID-token strings are never accepted by this flow.
    const callback = new URL(callbackUrl.href);
    callback.searchParams.set("code", code);
    callback.searchParams.set("state", state);
    if (typeof request?.url === "string" && request.url.startsWith("/")) {
      const actualCallback = new URL(request.url, callbackUrl.origin);
      if (actualCallback.origin !== callbackUrl.origin || actualCallback.pathname !== callbackUrl.pathname ||
          actualCallback.searchParams.get("code") !== code || actualCallback.searchParams.get("state") !== state) throw invalid();
      callback.href = actualCallback.href;
    }
    let claims;
    try {
      claims = await completeAuthorizationCode({
        currentUrl: callback.href,
        redirectUri: callbackUrl.href,
        codeVerifier: transaction.codeVerifier,
        expectedState: state,
        expectedNonce: transaction.nonce,
        clientId,
        issuer: issuerUrl.href
      });
    } catch {
      // Do not forward token endpoint, provider, or library diagnostics to callers.
      throw invalid();
    }
    const audienceMatches = Array.isArray(claims?.aud) ? claims.aud.includes(clientId) : claims?.aud === clientId;
    const authorizedPartyMatches = !Array.isArray(claims?.aud) || claims.aud.length <= 1 || claims.azp === clientId;
    const tokenNow = Math.floor(current / 1000);
    if (!claims || claims.iss !== issuerUrl.href || !audienceMatches || !authorizedPartyMatches || claims.nonce !== transaction.nonce ||
        typeof claims.sub !== "string" || !claims.sub.trim() || claims.sub.length > 255 ||
        !Number.isInteger(claims.exp) || !Number.isInteger(claims.iat) ||
        claims.exp <= tokenNow || claims.iat > tokenNow + 60 || claims.iat < tokenNow - maxIdTokenAgeSeconds || claims.exp <= claims.iat) throw invalid();
    {
      let allowed = false;
      try { allowed = await authorizeIdentity({ issuer: claims.iss, subject: claims.sub }) === true; } catch {}
      if (!allowed) throw invalid();
    }
    const sessionToken = await sessionService.issue({ issuer: issuerUrl.href, subject: claims.sub });
    if (typeof sessionToken !== "string" || sessionToken.length < 20 || sessionToken.length > 16384) throw new Error("Session issuance failed.");
    try {
      await writeSessionCookie(response, sessionToken);
    } catch {
      // A session without a browser cookie is unusable; revoke it to avoid an orphaned session.
      try { await revokeSession(sessionToken); } catch {}
      throw new Error("Session cookie setup failed.");
    }
    return Object.freeze({ authenticated: true });
  }
  async function getSessionStatus({ request }) {
    const token = await readSessionToken(request);
    if (!token) return Object.freeze({ authenticated: false });
    const session = await verifySession(token);
    return Object.freeze({ authenticated: Boolean(session) });
  }
  async function logout({ request, response }) {
    try {
      const token = await readSessionToken(request);
      if (typeof token === "string" && token.length >= 20 && token.length <= 16384) await revokeSession(token);
    } finally {
      // Clear the browser cookie even if session lookup or revocation fails.
      await clearSessionCookie(response);
    }
    return Object.freeze({ authenticated: false });
  }
  return Object.freeze({ beginLogin, completeLogin, getSessionStatus, logout, clearLoginStateCookie });
}
