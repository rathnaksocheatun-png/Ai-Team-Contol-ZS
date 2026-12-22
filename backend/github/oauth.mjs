import { encryptProviderSecret, decryptProviderSecret } from "../security/provider-secret-envelope.mjs";

const AUTHORIZE_URL = "https://github.com/login/oauth/authorize";
const TOKEN_URL = "https://github.com/login/oauth/access_token";
const PROFILE_URL = "https://api.github.com/user";

function required(value, name) {
  if (typeof value !== "string" || !value.trim()) throw new Error(name + " is not configured.");
  return value.trim();
}

function validateCallbackUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new TypeError("GITHUB_APP_CALLBACK_URL must be an absolute HTTPS URL.");
  }
  const localHttp = url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if ((url.protocol !== "https:" && !localHttp) || url.username || url.password || url.hash) {
    throw new TypeError("GITHUB_APP_CALLBACK_URL must use HTTPS and cannot contain credentials or a fragment.");
  }
  return url.toString();
}

function validateOwnerId(ownerId) {
  if (typeof ownerId !== "string" || ownerId.length < 1 || ownerId.length > 256) {
    throw new TypeError("A valid signed-in application owner is required.");
  }
}

function encryptedToken(token, key, ownerId, accountId, kind) {
  if (typeof token !== "string" || !token) return null;
  return encryptProviderSecret({
    secret: token,
    key,
    ownerId,
    providerId: "github",
    credentialId: "account:" + accountId + ":" + kind
  });
}

export function createGitHubAppOAuth({ clientId, clientSecret, callbackUrl, transactions, sessions, identities, encryptionKey, fetchImpl = fetch, now = Date.now }) {
  const configuredClientId = required(clientId, "GITHUB_APP_CLIENT_ID");
  const configuredClientSecret = required(clientSecret, "GITHUB_APP_CLIENT_SECRET");
  const configuredCallbackUrl = validateCallbackUrl(required(callbackUrl, "GITHUB_APP_CALLBACK_URL"));
  if (!transactions || typeof transactions.begin !== "function" || typeof transactions.consume !== "function" ||
      !sessions || typeof sessions.get !== "function" || typeof sessions.rotate !== "function" ||
      !identities || typeof identities.upsert !== "function" || typeof identities.get !== "function" ||
      typeof identities.list !== "function" || typeof fetchImpl !== "function") {
    throw new TypeError("OAuth transaction, session, identity stores, and fetch are required.");
  }
  if (!Buffer.isBuffer(encryptionKey) || encryptionKey.length !== 32) {
    throw new TypeError("A 32-byte credential encryption key is required.");
  }

  async function exchange(body) {
    const response = await fetchImpl(TOKEN_URL, {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000)
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || typeof result.access_token !== "string" || result.error) {
      throw new Error("GitHub token exchange failed. Check the GitHub App OAuth configuration.");
    }
    return result;
  }

  async function accessToken(ownerId, accountId) {
    const identity = await identities.get(ownerId, accountId);
    if (!identity) throw new Error("The selected GitHub account is not linked to this user.");
    const expiresAt = identity.token_expires_at ? new Date(identity.token_expires_at).getTime() : 0;
    if (!identity.token_expires_at || expiresAt > now() + 60_000) {
      return decryptProviderSecret({
        envelope: identity.encrypted_access_token,
        key: encryptionKey,
        ownerId,
        providerId: "github",
        credentialId: "account:" + accountId + ":access"
      });
    }
    if (!identity.encrypted_refresh_token) throw new Error("GitHub authorization expired. Reconnect this account.");
    const refreshToken = decryptProviderSecret({
      envelope: identity.encrypted_refresh_token,
      key: encryptionKey,
      ownerId,
      providerId: "github",
      credentialId: "account:" + accountId + ":refresh"
    });
    const renewed = await exchange({
      client_id: configuredClientId,
      client_secret: configuredClientSecret,
      grant_type: "refresh_token",
      refresh_token: refreshToken
    });
    const encryptedRefreshToken = typeof renewed.refresh_token === "string" && renewed.refresh_token
      ? encryptedToken(renewed.refresh_token, encryptionKey, ownerId, accountId, "refresh")
      : identity.encrypted_refresh_token;
    await identities.upsert({
      ownerId,
      accountId,
      login: identity.login,
      displayName: identity.display_name,
      avatarUrl: identity.avatar_url,
      encryptedAccessToken: encryptedToken(renewed.access_token, encryptionKey, ownerId, accountId, "access"),
      encryptedRefreshToken,
      tokenExpiresAt: Number.isFinite(renewed.expires_in) ? new Date(now() + renewed.expires_in * 1000) : null
    });
    return renewed.access_token;
  }

  return Object.freeze({
    async begin({ sessionId, intentOwnerId = null }) {
      const activeSession = await sessions.get({ sessionId });
      if (!activeSession) throw new Error("A valid browser session is required to start GitHub authorization.");
      if (intentOwnerId !== null && intentOwnerId !== activeSession.ownerId) {
        throw new Error("The account-link request does not match the signed-in owner.");
      }
      const transaction = await transactions.begin({ sessionId, intentOwnerId });
      const url = new URL(AUTHORIZE_URL);
      url.searchParams.set("client_id", configuredClientId);
      url.searchParams.set("redirect_uri", configuredCallbackUrl);
      url.searchParams.set("state", transaction.state);
      url.searchParams.set("code_challenge", transaction.codeChallenge);
      url.searchParams.set("code_challenge_method", transaction.codeChallengeMethod);
      return Object.freeze({ url: url.toString(), expiresAt: transaction.expiresAt });
    },

    async complete({ code, state, sessionId, sessionOwnerId }) {
      validateOwnerId(sessionOwnerId);
      if (typeof code !== "string" || code.length < 1 || code.length > 2048) {
        throw new TypeError("A valid GitHub authorization code is required.");
      }
      const activeSession = await sessions.get({ sessionId });
      if (!activeSession || activeSession.ownerId !== sessionOwnerId) {
        throw new Error("The signed-in session is no longer valid.");
      }
      const transaction = await transactions.consume({ returnedState: state, sessionId });
      if (!transaction) throw new Error("GitHub authorization state is invalid, expired, or already used.");
      if (transaction.intentOwnerId && transaction.intentOwnerId !== sessionOwnerId) {
        throw new Error("The GitHub account-link request does not match the signed-in owner.");
      }

      const tokenBody = await exchange({
        client_id: configuredClientId,
        client_secret: configuredClientSecret,
        code,
        redirect_uri: configuredCallbackUrl,
        code_verifier: transaction.codeVerifier
      });
      const profileResponse = await fetchImpl(PROFILE_URL, {
        headers: {
          accept: "application/vnd.github+json",
          authorization: "Bearer " + tokenBody.access_token,
          "x-github-api-version": "2022-11-28"
        },
        signal: AbortSignal.timeout(10_000)
      });
      const profile = await profileResponse.json().catch(() => ({}));
      if (!profileResponse.ok || !Number.isSafeInteger(profile.id) || profile.id < 1 ||
          typeof profile.login !== "string" || !/^[A-Za-z0-9-]{1,39}$/.test(profile.login)) {
        throw new Error("GitHub profile verification failed.");
      }

      const accountId = String(profile.id);
      const ownerId = transaction.intentOwnerId || "github:" + profile.id;
      await identities.upsert({
        ownerId,
        accountId,
        login: profile.login,
        displayName: typeof profile.name === "string" ? profile.name.slice(0, 256) : null,
        avatarUrl: typeof profile.avatar_url === "string" ? profile.avatar_url : null,
        encryptedAccessToken: encryptedToken(tokenBody.access_token, encryptionKey, ownerId, accountId, "access"),
        encryptedRefreshToken: encryptedToken(tokenBody.refresh_token, encryptionKey, ownerId, accountId, "refresh"),
        tokenExpiresAt: Number.isFinite(tokenBody.expires_in) ? new Date(now() + tokenBody.expires_in * 1000) : null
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
    },

    async getAccessToken({ ownerId, accountId }) { return accessToken(ownerId, String(accountId)); },

    async listAccounts(ownerId) {
      return identities.list(ownerId);
    },

    async listRepositories({ ownerId, accountId }) {
      const token = await accessToken(ownerId, String(accountId));
      const response = await fetchImpl("https://api.github.com/user/repos?per_page=100&sort=updated", {
        headers: {
          accept: "application/vnd.github+json",
          authorization: "Bearer " + token,
          "x-github-api-version": "2022-11-28"
        },
        signal: AbortSignal.timeout(10_000)
      });
      if (!response.ok) throw new Error("Unable to list repositories for the selected GitHub account.");
      const repositories = await response.json();
      if (!Array.isArray(repositories)) throw new Error("GitHub returned an invalid repository list.");
      return repositories.map(repo => ({
        id: repo.id,
        fullName: repo.full_name,
        name: repo.name,
        private: repo.private === true,
        defaultBranch: repo.default_branch,
        permissions: repo.permissions ? {
          admin: repo.permissions.admin === true,
          push: repo.permissions.push === true,
          pull: repo.permissions.pull === true
        } : null
      }));
    }
  });
}
