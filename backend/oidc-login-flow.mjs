import { createHash, randomBytes } from "node:crypto";

const b64url = bytes => Buffer.from(bytes).toString("base64url");
const digest = value => createHash("sha256").update(value, "utf8").digest("hex");
const invalid = () => Object.assign(new Error("Login request is invalid or expired."), { code: "unauthorized" });
const safeUrl = (value, name) => {
  let url;
  try { url = new URL(value); } catch { throw new TypeError(name + " must be a valid HTTPS URL."); }
  if (url.protocol !== "https:" || url.username || url.password || url.hash) throw new TypeError(name + " must be a safe HTTPS URL.");
  return url;
};

export function createOidcLoginFlow({
  issuer, authorizationEndpoint, clientId, redirectUri, transactionStore,
  exchangeCode, verifyIdToken, sessionService, writeSessionCookie,
  clearSessionCookie, readSessionToken, revokeSession,
  now = () => Date.now(), transactionTtlMs = 5 * 60 * 1000
}) {
  const issuerUrl = safeUrl(issuer, "OIDC issuer");
  const authorizationUrl = safeUrl(authorizationEndpoint, "OIDC authorization endpoint");
  const callbackUrl = safeUrl(redirectUri, "OIDC redirect URI");
  if (typeof clientId !== "string" || !clientId.trim() || clientId.length > 512) throw new TypeError("OIDC client ID is required.");
  if (!transactionStore || typeof transactionStore.put !== "function" || typeof transactionStore.consume !== "function") throw new TypeError("Atomic durable login transaction storage is required.");
  for (const [name, fn] of Object.entries({ exchangeCode, verifyIdToken, writeSessionCookie, clearSessionCookie, readSessionToken, revokeSession })) {
    if (typeof fn !== "function") throw new TypeError(name + " adapter is required.");
  }
  if (!sessionService || typeof sessionService.issue !== "function") throw new TypeError("sessionService.issue adapter is required.");
  if (!Number.isInteger(transactionTtlMs) || transactionTtlMs < 60000 || transactionTtlMs > 600000) throw new RangeError("Login transaction lifetime is invalid.");

  async function beginLogin() {
    const state = b64url(randomBytes(32));
    const nonce = b64url(randomBytes(32));
    const verifier = b64url(randomBytes(32));
    const challenge = b64url(createHash("sha256").update(verifier).digest());
    const createdAt = now();
    if (!Number.isFinite(createdAt)) throw new Error("Clock unavailable.");
    await transactionStore.put({
      stateHash: digest(state), nonce, codeVerifier: verifier, createdAt,
      expiresAt: createdAt + transactionTtlMs, issuer: issuerUrl.href
    });
    const url = new URL(authorizationUrl.href);
    url.searchParams.set("client_id", clientId);
    url.searchParams.set("redirect_uri", callbackUrl.href);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", "openid profile email");
    url.searchParams.set("state", state);
    url.searchParams.set("nonce", nonce);
    url.searchParams.set("code_challenge", challenge);
    url.searchParams.set("code_challenge_method", "S256");
    return Object.freeze({ redirectUrl: url.href });
  }

  async function completeLogin({ state, code, response }) {
    if (typeof state !== "string" || state.length < 32 || state.length > 256 ||
        typeof code !== "string" || !code.trim() || code.length > 4096) throw invalid();
    const transaction = await transactionStore.consume({ stateHash: digest(state) });
    const current = now();
    if (!transaction || transaction.issuer !== issuerUrl.href || !Number.isFinite(current) ||
        transaction.expiresAt <= current || transaction.createdAt > current + 30000 ||
        typeof transaction.nonce !== "string" || typeof transaction.codeVerifier !== "string") throw invalid();

    const tokenResponse = await exchangeCode({
      code, redirectUri: callbackUrl.href, codeVerifier: transaction.codeVerifier,
      clientId, issuer: issuerUrl.href
    });
    if (!tokenResponse || typeof tokenResponse.idToken !== "string" || tokenResponse.idToken.length > 16384) throw invalid();

    const claims = await verifyIdToken(tokenResponse.idToken, {
      issuer: issuerUrl.href, audience: clientId, nonce: transaction.nonce
    });
    const audienceMatches = Array.isArray(claims?.aud) ? claims.aud.includes(clientId) : claims?.aud === clientId;
    if (!claims || claims.iss !== issuerUrl.href || !audienceMatches ||
        claims.nonce !== transaction.nonce || typeof claims.sub !== "string" ||
        !claims.sub.trim() || claims.sub.length > 255 ||
        !Number.isInteger(claims.exp) || !Number.isInteger(claims.iat) ||
        claims.exp <= Math.floor(current / 1000) ||
        claims.iat > Math.floor(current / 1000) + 60 || claims.exp <= claims.iat) throw invalid();

    const sessionToken = await sessionService.issue({ issuer: issuerUrl.href, subject: claims.sub });
    if (typeof sessionToken !== "string" || sessionToken.length < 20 || sessionToken.length > 16384) throw new Error("Session issuance failed.");
    await writeSessionCookie(response, sessionToken);
    return Object.freeze({ authenticated: true });
  }

  async function logout({ request, response }) {
    const token = await readSessionToken(request);
    if (typeof token === "string" && token.length >= 20 && token.length <= 16384) await revokeSession(token);
    await clearSessionCookie(response);
    return Object.freeze({ authenticated: false });
  }

  return Object.freeze({ beginLogin, completeLogin, logout });
}
