import test from "node:test";
import assert from "node:assert/strict";
import { createGitHubAppOAuth } from "../backend/github/oauth.mjs";
import { decryptProviderSecret } from "../backend/security/provider-secret-envelope.mjs";

const KEY = Buffer.alloc(32, 7);
const NOW = Date.now();

function fixture({ intentOwnerId = null, ownerId = "anonymous:browser", fetchImpl } = {}) {
  const calls = { consumed: 0, rotations: [], identities: [], requests: [] };
  const transactions = {
    async begin({ sessionId, intentOwnerId: requestedOwner }) {
      assert.equal(sessionId, "session-id");
      assert.equal(requestedOwner, intentOwnerId);
      return {
        state: "A".repeat(43),
        codeChallenge: "B".repeat(43),
        codeChallengeMethod: "S256",
        expiresAt: NOW + 300_000
      };
    },
    async consume({ returnedState, sessionId }) {
      calls.consumed += 1;
      assert.equal(returnedState, "A".repeat(43));
      assert.equal(sessionId, "session-id");
      return {
        codeVerifier: "C".repeat(43),
        nonce: "D".repeat(43),
        intentOwnerId
      };
    }
  };
  const sessions = {
    async get({ sessionId }) {
      assert.equal(sessionId, "session-id");
      return { ownerId };
    },
    async rotate(args) {
      calls.rotations.push(args);
      return { sessionId: "rotated-session", cookie: "session-cookie" };
    }
  };
  const identities = {
    async upsert(record) { calls.identities.push(record); },
    async get() { return null; },
    async list() { return []; }
  };
  let sequence = 0;
  const mockedFetch = fetchImpl ?? (async (url, options) => {
    calls.requests.push({ url: String(url), options });
    sequence += 1;
    if (sequence === 1) {
      return { ok: true, json: async () => ({
        access_token: "gho_test_access_token",
        refresh_token: "ghr_test_refresh_token",
        expires_in: 3600
      }) };
    }
    return { ok: true, json: async () => ({
      id: 12345,
      login: "example-user",
      name: "Example User",
      avatar_url: "https://avatars.githubusercontent.com/u/12345"
    }) };
  });
  const oauth = createGitHubAppOAuth({
    clientId: "Iv1.test-client",
    clientSecret: "test-client-secret",
    callbackUrl: "https://example.com/auth/github/callback",
    transactions,
    sessions,
    identities,
    encryptionKey: KEY,
    fetchImpl: mockedFetch,
    now: () => NOW
  });
  return { oauth, calls };
}

test("starts GitHub authorization only from a valid session and returns PKCE URL", async () => {
  const { oauth } = fixture();
  const started = await oauth.begin({ sessionId: "session-id" });
  const url = new URL(started.url);
  assert.equal(url.origin, "https://github.com");
  assert.equal(url.pathname, "/login/oauth/authorize");
  assert.equal(url.searchParams.get("client_id"), "Iv1.test-client");
  assert.equal(url.searchParams.get("state"), "A".repeat(43));
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
});

test("links GitHub account to the current app owner and rotates the session", async () => {
  const { oauth, calls } = fixture({ intentOwnerId: "app-user-1", ownerId: "app-user-1" });
  const result = await oauth.complete({
    code: "authorization-code",
    state: "A".repeat(43),
    sessionId: "session-id",
    sessionOwnerId: "app-user-1"
  });
  assert.equal(result.ownerId, "app-user-1");
  assert.equal(result.account.id, "12345");
  assert.equal(result.account.login, "example-user");
  assert.equal(calls.identities.length, 1);
  const stored = calls.identities[0];
  assert.equal(stored.ownerId, "app-user-1");
  assert.equal(stored.accountId, "12345");
  assert.equal(decryptProviderSecret({
    envelope: stored.encryptedAccessToken,
    key: KEY,
    ownerId: "app-user-1",
    providerId: "github",
    credentialId: "account:12345:access"
  }), "gho_test_access_token");
  assert.equal(decryptProviderSecret({
    envelope: stored.encryptedRefreshToken,
    key: KEY,
    ownerId: "app-user-1",
    providerId: "github",
    credentialId: "account:12345:refresh"
  }), "ghr_test_refresh_token");
  assert.deepEqual(calls.rotations, [{
    sessionId: "session-id",
    ownerId: "app-user-1",
    newOwnerId: "app-user-1"
  }]);
});

test("supports first-time GitHub sign-in by rotating anonymous session to GitHub owner", async () => {
  const { oauth, calls } = fixture();
  const result = await oauth.complete({
    code: "authorization-code",
    state: "A".repeat(43),
    sessionId: "session-id",
    sessionOwnerId: "anonymous:browser"
  });
  assert.equal(result.ownerId, "github:12345");
  assert.equal(calls.identities[0].ownerId, "github:12345");
  assert.equal(calls.rotations[0].ownerId, "anonymous:browser");
  assert.equal(calls.rotations[0].newOwnerId, "github:12345");
});

test("rejects a mismatched session owner before consuming OAuth state", async () => {
  const { oauth, calls } = fixture({ ownerId: "real-owner" });
  await assert.rejects(oauth.complete({
    code: "authorization-code",
    state: "A".repeat(43),
    sessionId: "session-id",
    sessionOwnerId: "attacker"
  }), /session is no longer valid/);
  assert.equal(calls.consumed, 0);
  assert.equal(calls.requests.length, 0);
});

test("rejects an account-link intent for a different owner", async () => {
  const { oauth, calls } = fixture({ intentOwnerId: "owner-b", ownerId: "owner-a" });
  await assert.rejects(oauth.complete({
    code: "authorization-code",
    state: "A".repeat(43),
    sessionId: "session-id",
    sessionOwnerId: "owner-a"
  }), /does not match the signed-in owner/);
  assert.equal(calls.consumed, 1);
  assert.equal(calls.requests.length, 0);
  assert.equal(calls.identities.length, 0);
});

test("requires a secure callback URL and valid encryption key", async () => {
  const base = {
    clientId: "client",
    clientSecret: "secret",
    transactions: { begin() {}, consume() {} },
    sessions: { get() {}, rotate() {} },
    identities: { upsert() {}, get() {}, list() {} },
    encryptionKey: KEY
  };
  assert.throws(() => createGitHubAppOAuth({ ...base, callbackUrl: "http://example.com/callback" }), /HTTPS/);
  assert.throws(() => createGitHubAppOAuth({ ...base, callbackUrl: "https://example.com/callback", encryptionKey: Buffer.alloc(8) }), /32-byte/);
});


test("preserves the existing encrypted refresh token when GitHub omits a replacement", async () => {
  const key = Buffer.alloc(32, 9);
  const oldRefresh = "ghr_existing_refresh_token";
  const oldEnvelope = (await import("../backend/security/provider-secret-envelope.mjs")).encryptProviderSecret({
    secret: oldRefresh, key, ownerId: "github:77", providerId: "github", credentialId: "account:77:refresh"
  });
  let saved;
  const identities = {
    async list() { return []; },
    async get() {
      return {
        login: "refresh-user", display_name: null, avatar_url: null,
        encrypted_access_token: (await import("../backend/security/provider-secret-envelope.mjs")).encryptProviderSecret({
          secret: "expired-access", key, ownerId: "github:77", providerId: "github", credentialId: "account:77:access"
        }),
        encrypted_refresh_token: oldEnvelope,
        token_expires_at: new Date(NOW - 1000)
      };
    },
    async upsert(row) { saved = row; }
  };
  const transactions = { async begin() {}, async consume() {} };
  const sessions = { async get() { return { ownerId: "github:77" }; }, async rotate() {} };
  const fetchImpl = async (url) => {
    assert.equal(String(url), "https://github.com/login/oauth/access_token");
    return { ok: true, json: async () => ({ access_token: "gho_new_access_token", expires_in: 3600 }) };
  };
  const oauth = createGitHubAppOAuth({
    clientId: "id", clientSecret: "secret", callbackUrl: "https://app.example/callback",
    transactions, sessions, identities, encryptionKey: key, fetchImpl, now: () => NOW
  });
  // Repository listing forces the expired access token through the refresh flow.
  const reposFetch = async (url) => {
    if (String(url) === "https://github.com/login/oauth/access_token") {
      return { ok: true, json: async () => ({ access_token: "gho_new_access_token", expires_in: 3600 }) };
    }
    return { ok: true, json: async () => [] };
  };
  const refreshedOAuth = createGitHubAppOAuth({
    clientId: "id", clientSecret: "secret", callbackUrl: "https://app.example/callback",
    transactions, sessions, identities, encryptionKey: key, fetchImpl: reposFetch, now: () => NOW
  });
  await refreshedOAuth.listRepositories({ ownerId: "github:77", accountId: "77" });
  assert.ok(saved.encryptedRefreshToken);
  assert.equal((await import("../backend/security/provider-secret-envelope.mjs")).decryptProviderSecret({
    envelope: saved.encryptedRefreshToken, key, ownerId: "github:77",
    providerId: "github", credentialId: "account:77:refresh"
  }), oldRefresh);
});

test("lists only repository metadata for a linked GitHub account", async () => {
  const rows = new Map();
  const calls = [];
  const identities = {
    async upsert(row) { rows.set(row.ownerId + ":" + row.accountId, row); },
    async list() { return []; },
    async get(ownerId, accountId) {
      const row = rows.get(ownerId + ":" + accountId);
      if (!row) return null;
      return {
        login: row.login, display_name: row.displayName, avatar_url: row.avatarUrl,
        encrypted_access_token: row.encryptedAccessToken,
        encrypted_refresh_token: row.encryptedRefreshToken,
        token_expires_at: row.tokenExpiresAt
      };
    }
  };
  const key = Buffer.alloc(32, 8);
  const transactions = {
    async begin() { return { state: "S".repeat(43), codeChallenge: "C".repeat(43), codeChallengeMethod: "S256", expiresAt: NOW + 1000 }; },
    async consume() { return { codeVerifier: "V".repeat(43), intentOwnerId: null }; }
  };
  const sessions = {
    async get() { return { ownerId: "anonymous:browser" }; },
    async rotate() { return { sessionId: "rotated", cookie: "secure" }; }
  };
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    if (String(url) === "https://github.com/login/oauth/access_token") {
      return { ok: true, json: async () => ({ access_token: "access-token", refresh_token: "refresh-token", expires_in: 3600 }) };
    }
    if (String(url) === "https://api.github.com/user") {
      return { ok: true, json: async () => ({ id: 12, login: "repo-user" }) };
    }
    if (String(url).startsWith("https://api.github.com/user/repos")) {
      return { ok: true, json: async () => [{ id: 1, full_name: "org/repo", name: "repo", private: true, default_branch: "main", permissions: { push: true } }] };
    }
    throw new Error("Unexpected request");
  };
  const oauth = createGitHubAppOAuth({
    clientId: "id", clientSecret: "secret", callbackUrl: "https://app.example/callback",
    transactions, sessions, identities, encryptionKey: key, fetchImpl, now: () => NOW
  });
  await oauth.complete({ code: "code", state: "S".repeat(43), sessionId: "session-id", sessionOwnerId: "anonymous:browser" });
  const repos = await oauth.listRepositories({ ownerId: "github:12", accountId: "12" });
  assert.deepEqual(repos.map(item => item.fullName), ["org/repo"]);
  assert.equal(repos[0].permissions.push, true);
  assert.ok(calls[2].options.headers.authorization.startsWith("Bearer "));
});
