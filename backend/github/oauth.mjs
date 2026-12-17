import { encryptProviderSecret } from "../security/provider-secret-envelope.mjs";

const AUTHORIZE_URL = "https://github.com/login/oauth/authorize";
const TOKEN_URL = "https://github.com/login/oauth/access_token";
const PROFILE_URL = "https://api.github.com/user";

function required(value, name) {
  if (typeof value !== "string" || !value.trim()) throw new Error(name + " is not configured.");
  return value.trim();
}

export function createGitHubAppOAuth({ clientId, clientSecret, callbackUrl, transactions, sessions, identities, encryptionKey, fetchImpl = fetch }) {
  const configuredClientId = required(clientId, "GITHUB_APP_CLIENT_ID");
  const configuredClientSecret = required(clientSecret, "GITHUB_APP_CLIENT_SECRET");
  const configuredCallbackUrl = required(callbackUrl, "GITHUB_APP_CALLBACK_URL");
  if (!transactions || !sessions || !identities || typeof fetchImpl !== "function") {
    throw new TypeError("OAuth transaction, session, identity stores, and fetch are required.");
  }
  if (!Buffer.isBuffer(encryptionKey) || encryptionKey.length !== 32) {
    throw new TypeError("A 32-byte credential encryption key is required.");
  }

  return Object.freeze({
    async begin({ sessionId }) {
      const transaction = await transactions.begin({ sessionId });
      const url = new URL(AUTHORIZE_URL);
      url.searchParams.set("client_id", configuredClientId);
      url.searchParams.set("redirect_uri", configuredCallbackUrl);
      url.searchParams.set("state", transaction.state);
      url.searchParams.set("code_challenge", transaction.codeChallenge);
      url.searchParams.set("code_challenge_method", transaction.codeChallengeMethod);
      return Object.freeze({ url: url.toString(), expiresAt: transaction.expiresAt });
    },

    async complete({ code, state, sessionId, sessionOwnerId }) {
      if (typeof code !== "string" || code.length < 1 || code.length > 2048) {
        throw new TypeError("A valid GitHub authorization code is required.");
      }
      const transaction = await transactions.consume({ returnedState: state, sessionId });
      if (!transaction) throw new Error("GitHub authorization state is invalid, expired, or already used.");

      const tokenResponse = await fetchImpl(TOKEN_URL, {
        method: "POST",
        headers: { accept: "application/json", "content-type": "application/json" },
        body: JSON.stringify({
          client_id: configuredClientId,
          client_secret: configuredClientSecret,
          code,
          redirect_uri: configuredCallbackUrl,
          code_verifier: transaction.codeVerifier
        }),
        signal: AbortSignal.timeout(10_000)
      });
      const tokenBody = await tokenResponse.json().catch(() => ({}));
      if (!tokenResponse.ok || typeof tokenBody.access_token !== "string" || tokenBody.error) {
        throw new Error("GitHub token exchange failed. Check the GitHub App OAuth configuration.");
      }

      const profileResponse = await fetchImpl(PROFILE_URL, {
        headers: {
          accept: "application/vnd.github+json",
          authorization: "Bearer " + tokenBody.access_token,
          "x-github-api-version": "2022-11-28"
        },
        signal: AbortSignal.timeout(10_000)
      });
      const profile = await profileResponse.json().catch(() => ({}));
      if (!profileResponse.ok || !Number.isSafeInteger(profile.id) || typeof profile.login !== "string") {
        throw new Error("GitHub profile verification failed.");
      }

      const ownerId = "github:" + profile.id;
      const accountId = String(profile.id);
      const encryptedAccessToken = encryptProviderSecret({
        secret: tokenBody.access_token,
        key: encryptionKey,
        ownerId,
        providerId: "github",
        credentialId: "account:" + accountId
      });
      await identities.upsert({
        ownerId,
        accountId,
        login: profile.login,
        displayName: typeof profile.name === "string" ? profile.name.slice(0, 256) : null,
        avatarUrl: typeof profile.avatar_url === "string" ? profile.avatar_url : null,
        encryptedAccessToken,
        tokenExpiresAt: Number.isFinite(tokenBody.expires_in) ? new Date(Date.now() + tokenBody.expires_in * 1000) : null
      });

      const rotated = await sessions.rotate({ sessionId, ownerId: sessionOwnerId, newOwnerId: ownerId });
      if (!rotated) throw new Error("Unable to establish a secure authenticated session.");
      return Object.freeze({
        ownerId,
        account: Object.freeze({
          id: accountId,
          login: profile.login,
          name: typeof profile.name === "string" ? profile.name : null,
          avatarUrl: typeof profile.avatar_url === "string" ? profile.avatar_url : null
        }),
        session: rotated
      });
    }
  });
}
