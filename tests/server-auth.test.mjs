import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "../backend/server.mjs";

const SESSION_ID = "A".repeat(43);
const COOKIE = "__Host-aitcc_session=" + SESSION_ID;

async function withServer(t, services = {}) {
  const server = createServer(services);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return "http://127.0.0.1:" + server.address().port;
}

function createServices({ ownerId = "app-user-1" } = {}) {
  const calls = { created: 0, begin: [], complete: [], revoked: [], repositories: [] };
  const sessionService = {
    async create(newOwnerId) {
      calls.created += 1;
      return { sessionId: SESSION_ID, cookie: COOKIE + "; Path=/; HttpOnly; Secure; SameSite=Lax" };
    },
    async get({ sessionId }) {
      if (sessionId !== SESSION_ID) return null;
      return { ownerId, csrfToken: "C".repeat(43) };
    },
    async verifyCsrf({ sessionId, suppliedToken }) {
      return sessionId === SESSION_ID && suppliedToken === "C".repeat(43);
    },
    async revoke({ sessionId }) {
      calls.revoked.push(sessionId);
      return true;
    },
    logoutCookie() { return "__Host-aitcc_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0"; }
  };
  const githubOAuth = {
    async begin(args) {
      calls.begin.push(args);
      return { url: "https://github.com/login/oauth/authorize?state=state", expiresAt: Date.now() + 300_000 };
    },
    async complete(args) {
      calls.complete.push(args);
      return { ownerId, account: { id: "12345", login: "sample" }, session: { cookie: COOKIE + "; Path=/; Secure; HttpOnly" } };
    },
    async listAccounts(requestOwnerId) {
      assert.equal(requestOwnerId, ownerId);
      return [{ account_id: "12345", login: "sample" }];
    },
    async listRepositories(args) {
      calls.repositories.push(args);
      return [{ id: 1, fullName: "org/project", name: "project", private: true }];
    }
  };
  return { sessionService, githubOAuth, calls };
}

test("GitHub start creates an anonymous session and binds authorization to it", async t => {
  const services = createServices({ ownerId: "anonymous:browser-1" });
  const base = await withServer(t, services);
  const response = await fetch(base + "/auth/github/start", { redirect: "manual" });
  assert.equal(response.status, 302);
  assert.match(response.headers.get("location"), /^https:\/\/github\.com\/login\/oauth\/authorize/);
  assert.match(response.headers.get("set-cookie"), /__Host-aitcc_session=/);
  assert.equal(services.calls.created, 1);
  assert.deepEqual(services.calls.begin, [{ sessionId: SESSION_ID, intentOwnerId: null }]);
});

test("GitHub start binds account linking to the already authenticated owner", async t => {
  const services = createServices({ ownerId: "github:12345" });
  const base = await withServer(t, services);
  const response = await fetch(base + "/auth/github/start", {
    redirect: "manual",
    headers: { cookie: COOKIE }
  });
  assert.equal(response.status, 302);
  assert.deepEqual(services.calls.begin, [{ sessionId: SESSION_ID, intentOwnerId: "github:12345" }]);
  assert.equal(response.headers.get("set-cookie"), null);
});

test("GitHub callback rotates the session and redirects without exposing tokens", async t => {
  const services = createServices({ ownerId: "anonymous:browser-1" });
  const base = await withServer(t, services);
  const response = await fetch(base + "/auth/github/callback?code=secret-code&state=opaque-state", {
    redirect: "manual",
    headers: { cookie: COOKIE }
  });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), "/?auth=connected");
  assert.match(response.headers.get("set-cookie"), /__Host-aitcc_session=/);
  assert.deepEqual(services.calls.complete, [{
    code: "secret-code",
    state: "opaque-state",
    sessionId: SESSION_ID,
    sessionOwnerId: "anonymous:browser-1"
  }]);
  assert.doesNotMatch(response.headers.get("location"), /secret-code|access_token/);
});

test("authenticated account and repository endpoints are owner-scoped", async t => {
  const services = createServices({ ownerId: "github:12345" });
  const base = await withServer(t, services);
  const me = await fetch(base + "/api/me", { headers: { cookie: COOKIE } });
  const meBody = await me.json();
  assert.equal(meBody.authenticated, true);
  assert.equal(meBody.ownerId, "github:12345");
  assert.equal(meBody.csrfToken, "C".repeat(43));
  assert.equal(meBody.accounts[0].account_id, "12345");

  const repos = await fetch(base + "/api/github/repos?accountId=12345", { headers: { cookie: COOKIE } });
  const repoBody = await repos.json();
  assert.equal(repos.status, 200);
  assert.equal(repoBody.repositories[0].fullName, "org/project");
  assert.deepEqual(services.calls.repositories, [{ ownerId: "github:12345", accountId: "12345" }]);
});

test("logout requires session-bound CSRF and revokes the session", async t => {
  const services = createServices({ ownerId: "github:12345" });
  const base = await withServer(t, services);
  const denied = await fetch(base + "/auth/logout", {
    method: "POST",
    headers: { cookie: COOKIE, "x-csrf-token": "wrong" }
  });
  assert.equal(denied.status, 403);
  assert.equal(services.calls.revoked.length, 0);

  const accepted = await fetch(base + "/auth/logout", {
    method: "POST",
    headers: { cookie: COOKIE, "x-csrf-token": "C".repeat(43) }
  });
  assert.equal(accepted.status, 204);
  assert.match(accepted.headers.get("set-cookie"), /Max-Age=0/);
  assert.deepEqual(services.calls.revoked, [SESSION_ID]);
});

test("authentication endpoints fail closed when services are not configured", async t => {
  const base = await withServer(t);
  const response = await fetch(base + "/auth/github/start");
  assert.equal(response.status, 503);
});
