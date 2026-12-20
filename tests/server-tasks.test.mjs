import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "../backend/server.mjs";

const SESSION_ID = "T".repeat(43);
const COOKIE = "__Host-aitcc_session=" + SESSION_ID;
const CSRF = "Q".repeat(43);
const TASK_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

async function withServer(t, { ownerId = "github:100", push = true, sharedTasks = new Map() } = {}) {
  const calls = { created: [], cancelled: [], approved: [], accountLookups: [], repositoryLookups: [] };
  const task = {
    id: TASK_ID,
    ownerId,
    githubAccountId: "100",
    githubLogin: "sample-user",
    repository: "org/project",
    description: "Build a secure dashboard.",
    status: "queued",
    taskVersion: 1,
    createdAt: new Date().toISOString()
  };
  if (!sharedTasks.has(TASK_ID)) sharedTasks.set(TASK_ID, task);
  const sessionService = {
    async get({ sessionId }) { return sessionId === SESSION_ID ? { ownerId, csrfToken: CSRF } : null; },
    async verifyCsrf({ sessionId, suppliedToken }) { return sessionId === SESSION_ID && suppliedToken === CSRF; }
  };
  const githubOAuth = {
    async listAccounts(requestOwner) {
      calls.accountLookups.push(requestOwner);
      return [{ account_id: "100", login: "sample-user" }];
    },
    async listRepositories(args) {
      calls.repositoryLookups.push(args);
      return [{ fullName: "org/project", permissions: { push } }];
    }
  };
  const taskStore = {
    async create(input) { calls.created.push(input); const created = { ...task, ...input }; sharedTasks.set(created.id, created); return created; },
    async list(requestOwner) { return [...sharedTasks.values()].filter(item => item.ownerId === requestOwner); },
    async get(requestOwner, id) { const stored = sharedTasks.get(id); return stored?.ownerId === requestOwner ? stored : null; },
    async cancel(input) { calls.cancelled.push(input); const stored = sharedTasks.get(input.taskId); return stored?.ownerId === input.ownerId ? { ...stored, status: "cancelled" } : null; },
    async approve(input) { calls.approved.push(input); const stored = sharedTasks.get(input.taskId); return stored?.ownerId === input.ownerId ? { ...stored, status: "approved", taskVersion: input.taskVersion + 1 } : null; }
  };
  const server = createServer({ sessionService, githubOAuth, taskStore });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return { base: "http://127.0.0.1:" + server.address().port, calls, task };
}

test("queues only a validated task for a linked account and writable repository", async t => {
  const { base, calls, task } = await withServer(t);
  const response = await fetch(base + "/api/tasks", {
    method: "POST",
    headers: { cookie: COOKIE, "x-csrf-token": CSRF, "content-type": "application/json" },
    body: JSON.stringify({
      account: "sample-user",
      accountId: "100",
      repository: "org/project",
      task: "Build a secure dashboard.",
      approved: true,
      idempotencyKey: TASK_ID
    })
  });
  const result = await response.json();
  assert.equal(response.status, 202);
  assert.equal(result.task.id, task.id);
  assert.equal(result.task.status, "queued");
  assert.match(result.message, /No AI provider call, code execution, or repository change/);
  assert.deepEqual(calls.created, [{
    ownerId: "github:100",
    githubAccountId: "100",
    githubLogin: "sample-user",
    repository: "org/project",
    description: "Build a secure dashboard.",
    idempotencyKey: TASK_ID
  }]);
  assert.deepEqual(calls.accountLookups, ["github:100"]);
  assert.deepEqual(calls.repositoryLookups, [{ ownerId: "github:100", accountId: "100" }]);
});

test("rejects unlinked accounts and repositories without write permission", async t => {
  const unlinked = await withServer(t);
  const badAccount = await fetch(unlinked.base + "/api/tasks", {
    method: "POST",
    headers: { cookie: COOKIE, "x-csrf-token": CSRF, "content-type": "application/json" },
    body: JSON.stringify({ account: "other-user", accountId: "100", repository: "org/project", task: "Build", approved: true, idempotencyKey: TASK_ID })
  });
  assert.equal(badAccount.status, 403);
  assert.equal(unlinked.calls.created.length, 0);

  const readOnly = await withServer(t, { push: false });
  const noWrite = await fetch(readOnly.base + "/api/tasks", {
    method: "POST",
    headers: { cookie: COOKIE, "x-csrf-token": CSRF, "content-type": "application/json" },
    body: JSON.stringify({ account: "sample-user", accountId: "100", repository: "org/project", task: "Build", approved: true, idempotencyKey: TASK_ID })
  });
  assert.equal(noWrite.status, 403);
  assert.equal(readOnly.calls.created.length, 0);
});

test("requires CSRF and a signed-in owner before task creation", async t => {
  const { base, calls } = await withServer(t);
  const response = await fetch(base + "/api/tasks", {
    method: "POST",
    headers: { cookie: COOKIE, "content-type": "application/json" },
    body: JSON.stringify({ account: "sample-user", accountId: "100", repository: "org/project", task: "Build", approved: true, idempotencyKey: TASK_ID })
  });
  assert.equal(response.status, 403);
  assert.equal(calls.created.length, 0);

  const anonymous = await withServer(t, { ownerId: "anonymous:browser" });
  const anonResponse = await fetch(anonymous.base + "/api/tasks", {
    method: "POST",
    headers: { cookie: COOKIE, "x-csrf-token": CSRF, "content-type": "application/json" },
    body: JSON.stringify({ account: "sample-user", accountId: "100", repository: "org/project", task: "Build", approved: true, idempotencyKey: TASK_ID })
  });
  assert.equal(anonResponse.status, 403);
});

test("lists, fetches, and cancels tasks only for the signed-in owner", async t => {
  const { base, calls, task } = await withServer(t);
  const list = await fetch(base + "/api/tasks", { headers: { cookie: COOKIE } });
  assert.equal((await list.json()).tasks[0].id, task.id);

  const detail = await fetch(base + "/api/tasks/" + TASK_ID, { headers: { cookie: COOKIE } });
  assert.equal((await detail.json()).task.id, task.id);

  const cancel = await fetch(base + "/api/tasks/" + TASK_ID + "/cancel", {
    method: "POST",
    headers: { cookie: COOKIE, "x-csrf-token": CSRF }
  });
  assert.equal(cancel.status, 200);
  assert.deepEqual(calls.cancelled, [{ ownerId: "github:100", taskId: TASK_ID }]);
});

test("requires CSRF and the exact plan version digest before approving a task", async t => {
  const { base, calls } = await withServer(t);
  const invalid = await fetch(base + "/api/tasks/" + TASK_ID + "/approve", {
    method: "POST", headers: { cookie: COOKIE, "x-csrf-token": CSRF, "content-type": "application/json" },
    body: JSON.stringify({ taskVersion: 1, approvalDigest: "bad" })
  });
  assert.equal(invalid.status, 400);
  assert.equal(calls.approved.length, 0);
  const approved = await fetch(base + "/api/tasks/" + TASK_ID + "/approve", {
    method: "POST", headers: { cookie: COOKIE, "x-csrf-token": CSRF, "content-type": "application/json" },
    body: JSON.stringify({ taskVersion: 2, approvalDigest: "a".repeat(64) })
  });
  assert.equal(approved.status, 200);
  assert.equal((await approved.json()).task.status, "approved");
  assert.deepEqual(calls.approved, [{ ownerId: "github:100", taskId: TASK_ID, taskVersion: 2, suppliedDigest: "a".repeat(64) }]);
});


test("isolates task listing, details, cancellation, and approval between owners", async t => {
  const sharedTasks = new Map();
  const ownerA = await withServer(t, { ownerId: "github:100", sharedTasks });
  const ownerB = await withServer(t, { ownerId: "github:200", sharedTasks });

  const ownerAList = await fetch(ownerA.base + "/api/tasks", { headers: { cookie: COOKIE } });
  assert.equal(ownerAList.status, 200);
  assert.equal((await ownerAList.json()).tasks[0].ownerId, "github:100");

  const ownerBList = await fetch(ownerB.base + "/api/tasks", { headers: { cookie: COOKIE } });
  assert.equal(ownerBList.status, 200);
  assert.deepEqual((await ownerBList.json()).tasks, []);

  const ownerBDetail = await fetch(ownerB.base + "/api/tasks/" + TASK_ID, { headers: { cookie: COOKIE } });
  assert.equal(ownerBDetail.status, 404);

  const ownerBCancel = await fetch(ownerB.base + "/api/tasks/" + TASK_ID + "/cancel", {
    method: "POST", headers: { cookie: COOKIE, "x-csrf-token": CSRF }
  });
  assert.equal(ownerBCancel.status, 404);

  const ownerBApprove = await fetch(ownerB.base + "/api/tasks/" + TASK_ID + "/approve", {
    method: "POST",
    headers: { cookie: COOKIE, "x-csrf-token": CSRF, "content-type": "application/json" },
    body: JSON.stringify({ taskVersion: 1, approvalDigest: "a".repeat(64) })
  });
  assert.equal(ownerBApprove.status, 404);

  const ownerAStillOwnsTask = await fetch(ownerA.base + "/api/tasks/" + TASK_ID, { headers: { cookie: COOKIE } });
  assert.equal(ownerAStillOwnsTask.status, 200);
  assert.equal((await ownerAStillOwnsTask.json()).task.status, "queued");
  assert.equal(ownerB.calls.cancelled.length, 1);
  assert.equal(ownerB.calls.approved.length, 1);
});

test("fails closed if persistent task queue is not configured", async t => {
  const server = createServer();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const response = await fetch("http://127.0.0.1:" + server.address().port + "/api/tasks");
  assert.equal(response.status, 503);
});
