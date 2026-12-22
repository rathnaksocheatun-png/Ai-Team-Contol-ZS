import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "../backend/server.mjs";

async function withServer(t) {
  const server = createServer();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

test("serves the dashboard and its same-origin assets", async t => {
  const base = await withServer(t);
  const page = await fetch(base);
  const html = await page.text();
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-type"), /text\/html/);
  assert.match(html, /AI Team Control Center/);
  const script = await fetch(`${base}/app.js`);
  assert.equal(script.status, 200);
  assert.match(await script.text(), /loadBackendStatus/);
  const languageScript = await fetch(`${base}/i18n.js`);
  assert.equal(languageScript.status, 200);
  assert.match(languageScript.headers.get("content-type"), /javascript/);
  assert.match(await languageScript.text(), /function setLanguage/);
  const style = await fetch(`${base}/styles.css`);
  assert.equal(style.status, 200);
  assert.match(style.headers.get("content-type"), /text\/css/);
});

test("health endpoint reports execution is disabled", async t => {
  const base = await withServer(t);
  const response = await fetch(`${base}/api/health`);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.executionEnabled, false);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
});

test("provider endpoint lists all five planned providers without enabling calls", async t => {
  const base = await withServer(t);
  const response = await fetch(`${base}/api/providers`);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(body.providers.map(provider => provider.id), ["openai", "anthropic", "google", "deepseek", "xai"]);
  assert.ok(body.providers.every(provider => provider.connected === false && provider.executionEnabled === false));
  assert.match(body.message, /stored encrypted by the signed-in owner/);
});

test("task endpoint validates but never starts execution", async t => {
  const base = await withServer(t);
  const response = await fetch(`${base}/api/tasks/validate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ account: "owner", repository: "owner/repo", task: "Inspect backend", approved: true })
  });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.task.execution, "not_started");
  assert.match(body.message, /No AI provider or GitHub operation/);
});

test("rejects cross-origin task requests", async t => {
  const base = await withServer(t);
  const response = await fetch(`${base}/api/tasks/validate`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://attacker.invalid" },
    body: JSON.stringify({ repository: "owner/repo", task: "Inspect", approved: true })
  });
  assert.equal(response.status, 403);
});

test("rejects task requests with a non-JSON content type", async t => {
  const base = await withServer(t);
  const response = await fetch(`${base}/api/tasks/validate`, {
    method: "POST",
    headers: { "content-type": "text/plain" },
    body: "not-json"
  });
  assert.equal(response.status, 415);
});

test("rejects malformed JSON", async t => {
  const base = await withServer(t);
  const response = await fetch(`${base}/api/tasks/validate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{broken"
  });
  assert.equal(response.status, 400);
});

test("rejects oversized JSON bodies", async t => {
  const base = await withServer(t);
  const response = await fetch(`${base}/api/tasks/validate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ repository: "owner/repo", task: "x".repeat(25 * 1024), approved: true })
  });
  assert.equal(response.status, 413);
});

function authenticatedFixtures(ownerId = "github:100", sharedNotes = new Map()) {
  const key = Buffer.alloc(32, 9);
  const sessionId = "S".repeat(43);
  const credentials = new Map();
  const notes = sharedNotes;
  const sessionService = {
    async get() { return { ownerId, csrfToken: "csrf-token" }; },
    async verifyCsrf({ suppliedToken }) { return suppliedToken === "csrf-token"; },
    async revoke() { return true; },
    logoutCookie() { return "__Host-aitcc_session=; Path=/; HttpOnly; Secure; Max-Age=0"; }
  };
  const credentialStore = {
    async upsert(row) { credentials.set(row.ownerId + ":" + row.providerId, row.envelope); },
    async get(ownerId, providerId) { return credentials.get(ownerId + ":" + providerId) ?? null; },
    async list(ownerId) {
      return [...credentials.keys()].filter(key => key.startsWith(ownerId + ":"))
        .map(key => ({ provider_id: key.split(":").at(-1), credential_id: "default" }));
    },
    async remove(ownerId, providerId) { return credentials.delete(ownerId + ":" + providerId); }
  };
  const trainingStore = {
    async upsert(row) { notes.set(row.ownerId + ":" + row.noteId, row); },
    async list(ownerId) { return [...notes.values()].filter(row => row.ownerId === ownerId); },
    async remove(ownerId, noteId) { return notes.delete(ownerId + ":" + noteId); }
  };
  return {
    key, sessionId, credentials, notes, sessionService, credentialStore, trainingStore,
    cookie: "__Host-aitcc_session=" + sessionId
  };
}

test("stores provider keys encrypted and only returns safe readiness metadata", async t => {
  const f = authenticatedFixtures();
  const server = createServer({
    sessionService: f.sessionService, credentialStore: f.credentialStore,
    encryptionKey: f.key, trainingStore: f.trainingStore
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = "http://127.0.0.1:" + server.address().port;
  const save = await fetch(base + "/api/providers/openai/credential", {
    method: "POST",
    headers: { cookie: f.cookie, "x-csrf-token": "csrf-token", "content-type": "application/json" },
    body: JSON.stringify({ apiKey: "sk-test-provider-secret" })
  });
  assert.equal(save.status, 200);
  const encrypted = f.credentials.get("github:100:openai");
  assert.ok(encrypted);
  assert.ok(!JSON.stringify(encrypted).includes("sk-test-provider-secret"));
  const status = await fetch(base + "/api/providers", { headers: { cookie: f.cookie } });
  const providerData = await status.json();
  assert.equal(providerData.providers.find(item => item.id === "openai").connected, true);
});

test("requires CSRF before saving provider credentials", async t => {
  const f = authenticatedFixtures();
  const server = createServer({
    sessionService: f.sessionService, credentialStore: f.credentialStore,
    encryptionKey: f.key, trainingStore: f.trainingStore
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const response = await fetch("http://127.0.0.1:" + server.address().port + "/api/providers/openai/credential", {
    method: "POST",
    headers: { cookie: f.cookie, "content-type": "application/json" },
    body: JSON.stringify({ apiKey: "sk-test-provider-secret" })
  });
  assert.equal(response.status, 403);
});

test("keeps private training notes scoped to the authenticated owner", async t => {
  const f = authenticatedFixtures();
  const server = createServer({
    sessionService: f.sessionService, credentialStore: f.credentialStore,
    encryptionKey: f.key, trainingStore: f.trainingStore
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = "http://127.0.0.1:" + server.address().port;
  const saved = await fetch(base + "/api/training/notes", {
    method: "POST",
    headers: { cookie: f.cookie, "x-csrf-token": "csrf-token", "content-type": "application/json" },
    body: JSON.stringify({ title: "Project rules", content: "Keep secrets on the backend." })
  });
  assert.equal(saved.status, 200);
  const listed = await fetch(base + "/api/training/notes", { headers: { cookie: f.cookie } });
  const result = await listed.json();
  assert.equal(result.notes.length, 1);
  assert.equal(result.notes[0].content, "Keep secrets on the backend.");
  assert.equal(result.notes[0].ownerId, "github:100");
});

test("keeps provider execution disabled even when a key is stored", async t => {
  const f = authenticatedFixtures();
  let invoked = false;
  const server = createServer({
    sessionService: f.sessionService,
    credentialStore: f.credentialStore,
    encryptionKey: f.key,
    providerCall: async () => { invoked = true; }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = "http://127.0.0.1:" + server.address().port;
  await fetch(base + "/api/providers/openai/credential", {
    method: "POST",
    headers: { cookie: f.cookie, "x-csrf-token": "csrf-token", "content-type": "application/json" },
    body: JSON.stringify({ apiKey: "sk-test-provider-secret" })
  });
  const response = await fetch(base + "/api/providers/openai/chat", {
    method: "POST",
    headers: { cookie: f.cookie, "x-csrf-token": "csrf-token", "content-type": "application/json" },
    body: JSON.stringify({ model: "model-test", prompt: "Test connection" })
  });
  assert.equal(response.status, 503);
  assert.equal(invoked, false);
});

test("queues an approved task only for a linked account and accessible repository", async t => {
  const f = authenticatedFixtures();
  const tasks = new Map();
  const taskStore = {
    async create(row) {
      const task = {
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        ownerId: row.ownerId,
        githubAccountId: row.githubAccountId,
        repository: row.repository,
        description: row.description,
        status: "queued",
        createdAt: new Date()
      };
      tasks.set(task.id, task);
      return task;
    },
    async list(ownerId) { return [...tasks.values()].filter(task => task.ownerId === ownerId); },
    async get(ownerId, id) { const task = tasks.get(id); return task?.ownerId === ownerId ? task : null; },
    async cancel({ ownerId, taskId }) {
      const task = await this.get(ownerId, taskId);
      if (!task) return null;
      task.status = "cancelled";
      return task;
    }
  };
  const githubOAuth = {
    async listAccounts() { return [{ account_id: "12345", login: "sample-user" }]; },
    async listRepositories() { return [{ fullName: "org/project", permissions: { push: true } }]; }
  };
  const server = createServer({
    sessionService: f.sessionService,
    githubOAuth,
    taskStore
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = "http://127.0.0.1:" + server.address().port;
  const queued = await fetch(base + "/api/tasks", {
    method: "POST",
    headers: { cookie: f.cookie, "x-csrf-token": "csrf-token", "content-type": "application/json" },
    body: JSON.stringify({
      account: "sample-user",
      accountId: "12345",
      repository: "org/project",
      task: "Prepare a website plan.",
      approved: true
    })
  });
  const result = await queued.json();
  assert.equal(queued.status, 202);
  assert.equal(result.task.status, "queued");
  assert.match(result.message, /No AI provider call/);
  const listed = await fetch(base + "/api/tasks", { headers: { cookie: f.cookie } });
  assert.equal((await listed.json()).tasks.length, 1);
});

test("rejects task queue submissions without CSRF approval", async t => {
  const f = authenticatedFixtures();
  const server = createServer({
    sessionService: f.sessionService,
    githubOAuth: { async listAccounts() { return []; }, async listRepositories() { return []; } },
    taskStore: { async create() { throw new Error("must not create"); } }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const response = await fetch("http://127.0.0.1:" + server.address().port + "/api/tasks", {
    method: "POST",
    headers: { cookie: f.cookie, "content-type": "application/json" },
    body: JSON.stringify({ account: "sample-user", accountId: "12345", repository: "org/project", task: "Task", approved: true })
  });
  assert.equal(response.status, 403);
});


test("rate-limits repeated authenticated provider credential writes", async t => {
  const f = authenticatedFixtures();
  const server = createServer({
    sessionService: f.sessionService,
    credentialStore: f.credentialStore,
    encryptionKey: f.key,
    rateLimiter: { async consume() { return { allowed: false, retryAfterMs: 60_000 }; } }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const response = await fetch("http://127.0.0.1:" + server.address().port + "/api/providers/openai/credential", {
    method: "POST",
    headers: { cookie: f.cookie, "x-csrf-token": "csrf-token", "content-type": "application/json" },
    body: JSON.stringify({ apiKey: "sk-test-provider-secret" })
  });
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("retry-after"), "60");
  assert.equal(f.credentials.size, 0);
});


test("private training notes cannot be listed or deleted by another owner", async t => {
  const sharedNotes = new Map();
  const ownerA = authenticatedFixtures("github:owner-a", sharedNotes);
  const ownerB = authenticatedFixtures("github:owner-b", sharedNotes);
  async function start(fixture) {
    const server = createServer({ sessionService: fixture.sessionService, trainingStore: fixture.trainingStore });
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    t.after(() => new Promise(resolve => server.close(resolve)));
    return "http://127.0.0.1:" + server.address().port;
  }
  const baseA = await start(ownerA);
  const baseB = await start(ownerB);

  const saved = await fetch(baseA + "/api/training/notes", {
    method: "POST",
    headers: { cookie: ownerA.cookie, "x-csrf-token": "csrf-token", "content-type": "application/json" },
    body: JSON.stringify({ title: "Private A", content: "Only owner A can read this." })
  });
  assert.equal(saved.status, 200);
  const noteId = (await saved.json()).noteId;

  const ownerBList = await fetch(baseB + "/api/training/notes", { headers: { cookie: ownerB.cookie } });
  assert.equal((await ownerBList.json()).notes.length, 0);

  const ownerBDelete = await fetch(baseB + "/api/training/notes/" + noteId, {
    method: "DELETE",
    headers: { cookie: ownerB.cookie, "x-csrf-token": "csrf-token" }
  });
  assert.equal(ownerBDelete.status, 200);
  assert.equal((await ownerBDelete.json()).removed, false);

  const ownerAList = await fetch(baseA + "/api/training/notes", { headers: { cookie: ownerA.cookie } });
  const remaining = await ownerAList.json();
  assert.equal(remaining.notes.length, 1);
  assert.equal(remaining.notes[0].content, "Only owner A can read this.");
});
