import test from "node:test";
import assert from "node:assert/strict";
import { createPostgresTaskStore } from "../backend/storage/postgres-task-store.mjs";

function createFakePool() {
  const tasks = new Map();
  const audit = [];
  const clone = row => row ? structuredClone(row) : null;
  async function query(sql, params = []) {
    if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)) return { rows: [], rowCount: 0 };
    if (sql.includes("INSERT INTO aitcc_tasks")) {
      const [id, owner_id, github_account_id, github_login, repository, description, idempotency_key] = params;
      if ([...tasks.values()].some(row => row.owner_id === owner_id && row.idempotency_key === idempotency_key)) return { rows: [], rowCount: 0 };
      const row = { id, owner_id, github_account_id, github_login, repository, description, status: "queued", task_version: 1, idempotency_key, plan: null, approval_digest: null, created_at: new Date(), updated_at: new Date() };
      tasks.set(id, row);
      return { rows: [clone(row)], rowCount: 1 };
    }
    if (sql.includes("SELECT * FROM aitcc_tasks WHERE owner_id = $1 AND idempotency_key = $2")) {
      const row = [...tasks.values()].find(item => item.owner_id === params[0] && item.idempotency_key === params[1]);
      return { rows: row ? [clone(row)] : [], rowCount: row ? 1 : 0 };
    }
    if (sql.includes("SELECT * FROM aitcc_tasks WHERE owner_id = $1 AND id = $2")) {
      const row = tasks.get(params[1]);
      const found = row?.owner_id === params[0] ? row : null;
      return { rows: found ? [clone(found)] : [], rowCount: found ? 1 : 0 };
    }
    if (sql.includes("SELECT * FROM aitcc_tasks WHERE owner_id = $1 ORDER BY created_at DESC")) {
      const rows = [...tasks.values()].filter(row => row.owner_id === params[0]).sort((a,b) => b.created_at - a.created_at).slice(0, params[1]).map(clone);
      return { rows, rowCount: rows.length };
    }
    if (sql.includes("UPDATE aitcc_tasks SET status = $1")) {
      const [status, owner, id, version] = params;
      const row = tasks.get(id);
      if (!row || row.owner_id !== owner || row.task_version !== version) return { rows: [], rowCount: 0 };
      row.status = status; row.task_version += 1; row.updated_at = new Date();
      return { rows: [clone(row)], rowCount: 1 };
    }
    if (sql.includes("UPDATE aitcc_tasks SET status = 'awaiting_approval'")) {
      const [plan, digest, version, owner, id, oldVersion, expiresAt] = params;
      const row = tasks.get(id);
      if (!row || row.owner_id !== owner || row.status !== "planning" || row.task_version !== oldVersion) return { rows: [], rowCount: 0 };
      row.status = "awaiting_approval"; row.plan = JSON.parse(plan); row.approval_digest = digest; row.approval_expires_at = expiresAt ? new Date(expiresAt) : null; row.worker_lease_token = null; row.worker_lease_expires_at = null; row.task_version = version; row.updated_at = new Date();
      return { rows: [clone(row)], rowCount: 1 };
    }
    if (sql.includes("UPDATE aitcc_tasks SET status = 'cancelled'")) {
      const [owner, id, version, expectedStatus] = params;
      const row = tasks.get(id);
      if (!row || row.owner_id !== owner || row.task_version !== version || row.status !== expectedStatus) return { rows: [], rowCount: 0 };
      row.status = "cancelled"; row.worker_lease_token = null; row.worker_lease_expires_at = null; row.approval_expires_at = null; row.task_version += 1; row.updated_at = new Date();
      return { rows: [clone(row)], rowCount: 1 };
    }
    if (sql.includes("UPDATE aitcc_tasks SET status = 'approved'")) {
      const [owner, id, version, digest, nowIso] = params;
      const row = tasks.get(id);
      if (!row || row.owner_id !== owner || row.status !== "awaiting_approval" || row.task_version !== version || row.approval_digest !== digest) return { rows: [], rowCount: 0 };
      if (row.approval_expires_at && row.approval_expires_at.getTime() <= Date.parse(nowIso)) return { rows: [], rowCount: 0 };
      row.status = "approved"; row.approval_expires_at = null; row.task_version += 1; row.updated_at = new Date();
      return { rows: [clone(row)], rowCount: 1 };
    }
    if (sql.includes("INSERT INTO aitcc_task_audit_events")) {
      audit.push({ event_id: params[0], owner_id: params[1], task_id: params[2], event_type: params[3], payload: JSON.parse(params[4]) });
      return { rows: [], rowCount: 1 };
    }
    throw new Error("Unexpected SQL: " + sql);
  }
  return {
    tasks, audit, query,
    async connect() { return { query, release() {} }; }
  };
}

function validTask(overrides = {}) {
  return {
    ownerId: "user-1",
    githubAccountId: "12345",
    githubLogin: "sample-user",
    repository: "org/project",
    description: "Build a simple landing page.",
    idempotencyKey: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    ...overrides
  };
}

test("creates an owner-scoped queued task and appends a safe audit event", async () => {
  const pool = createFakePool();
  const store = createPostgresTaskStore({ pool });
  const task = await store.create(validTask());
  assert.equal(task.status, "queued");
  assert.equal(task.taskVersion, 1);
  assert.equal(task.ownerId, "user-1");
  assert.equal(pool.audit.length, 1);
  assert.equal(pool.audit[0].event_type, "task.created");
  assert.equal(JSON.stringify(pool.audit[0].payload).includes("Build a simple landing page"), false);
});

test("idempotent retry returns the same task but rejects changed content", async () => {
  const pool = createFakePool();
  const store = createPostgresTaskStore({ pool });
  const first = await store.create(validTask());
  const retry = await store.create(validTask());
  assert.equal(retry.id, first.id);
  await assert.rejects(store.create(validTask({ description: "A different task." })), /different task/);
  assert.equal(pool.tasks.size, 1);
});

test("task reads and lists never cross owner boundaries", async () => {
  const pool = createFakePool();
  const store = createPostgresTaskStore({ pool });
  const task = await store.create(validTask());
  assert.equal(await store.get("user-2", task.id), null);
  assert.equal((await store.list("user-2")).length, 0);
  assert.equal((await store.list("user-1"))[0].id, task.id);
});


test("task mutations cannot cross owner boundaries", async () => {
  const pool = createFakePool();
  const store = createPostgresTaskStore({ pool });
  const created = await store.create(validTask());
  await store.transition({ ownerId: "user-1", taskId: created.id, nextStatus: "planning" });
  const pending = await store.setPlanForApproval({
    ownerId: "user-1",
    taskId: created.id,
    plan: { steps: ["Review the requested changes"], files: ["README.md"] }
  });

  assert.equal(await store.cancel({ ownerId: "user-2", taskId: created.id }), null);
  assert.equal(await store.approve({
    ownerId: "user-2",
    taskId: created.id,
    taskVersion: pending.taskVersion,
    suppliedDigest: pending.approvalDigest
  }), null);

  const stillOwnedByOriginalUser = await store.get("user-1", created.id);
  assert.equal(stillOwnedByOriginalUser.status, "awaiting_approval");
  assert.equal(stillOwnedByOriginalUser.taskVersion, pending.taskVersion);
  assert.deepEqual(pool.audit.map(event => event.owner_id), ["user-1", "user-1", "user-1"]);
});

test("enforces state transitions and prevents approval bypass", async () => {
  const pool = createFakePool();
  const store = createPostgresTaskStore({ pool });
  const task = await store.create(validTask());
  await assert.rejects(store.transition({ ownerId: "user-1", taskId: task.id, nextStatus: "approved" }), /dedicated approval/);
  const planning = await store.transition({ ownerId: "user-1", taskId: task.id, nextStatus: "planning" });
  assert.equal(planning.status, "planning");
  await assert.rejects(store.transition({ ownerId: "user-1", taskId: task.id, nextStatus: "completed" }), /dedicated approval/);
});

test("binds approval to the exact owner, account, repository, task version and plan", async () => {
  const pool = createFakePool();
  const store = createPostgresTaskStore({ pool });
  const created = await store.create(validTask());
  await store.transition({ ownerId: "user-1", taskId: created.id, nextStatus: "planning" });
  const plan = { steps: ["Create a page", "Add responsive styles"], files: ["index.html", "styles.css"] };
  const pending = await store.setPlanForApproval({ ownerId: "user-1", taskId: created.id, plan });
  assert.equal(pending.status, "awaiting_approval");
  assert.ok(pending.approvalDigest);
  await assert.rejects(store.approve({ ownerId: "user-1", taskId: created.id, taskVersion: pending.taskVersion, suppliedDigest: "0".repeat(64) }), /does not match/);
  const approved = await store.approve({ ownerId: "user-1", taskId: created.id, taskVersion: pending.taskVersion, suppliedDigest: pending.approvalDigest });
  assert.equal(approved.status, "approved");
  assert.equal(approved.taskVersion, pending.taskVersion + 1);
});

test("cancels queued tasks and refuses cancellation after a terminal state", async () => {
  const pool = createFakePool();
  const store = createPostgresTaskStore({ pool });
  const task = await store.create(validTask());
  const cancelled = await store.cancel({ ownerId: "user-1", taskId: task.id });
  assert.equal(cancelled.status, "cancelled");
  await assert.rejects(store.cancel({ ownerId: "user-1", taskId: task.id }), /Invalid task transition/);
});

test("cancel can be safely passed as a standalone method reference", async () => {
  const pool = createFakePool();
  const store = createPostgresTaskStore({ pool });
  const task = await store.create(validTask());
  const { cancel } = store;
  const result = await cancel({ ownerId: "user-1", taskId: task.id });
  assert.equal(result.status, "cancelled");
  assert.equal(pool.audit.at(-1).event_type, "task.cancelled");
});

test("rejects malformed task data and requires transactional PostgreSQL pool", async () => {
  assert.throws(() => createPostgresTaskStore({ pool: { query() {} } }), /connect/);
  const store = createPostgresTaskStore({ pool: createFakePool() });
  await assert.rejects(store.create(validTask({ githubAccountId: "not-a-number" })), /GitHub account ID/);
  await assert.rejects(store.create(validTask({ repository: "../secret" })), /owner\/repository/);
  await assert.rejects(store.create(validTask({ idempotencyKey: "bad" })), /UUID/);
});

test("enforces approval expiry boundaries, one-time replay protection, and stale version rejection", async () => {
  let current = new Date("2026-12-24T00:00:00Z");
  const pool = createFakePool();
  const store = createPostgresTaskStore({ pool, now: () => current, approvalTtlMs: 60_000 });
  const created = await store.create(validTask());
  await store.transition({ ownerId: "user-1", taskId: created.id, nextStatus: "planning" });
  const pending = await store.setPlanForApproval({
    ownerId: "user-1",
    taskId: created.id,
    plan: { steps: ["step 1"], files: ["a.js"] }
  });
  assert.ok(pending.approvalExpiresAt instanceof Date);

  // Stale version fails
  await assert.rejects(store.approve({
    ownerId: "user-1", taskId: created.id, taskVersion: pending.taskVersion - 1, suppliedDigest: pending.approvalDigest
  }), /does not match/);

  // Exact expiry boundary fails closed
  current = new Date(pending.approvalExpiresAt.getTime());
  await assert.rejects(store.approve({
    ownerId: "user-1", taskId: created.id, taskVersion: pending.taskVersion, suppliedDigest: pending.approvalDigest
  }), /expired/);

  // 1 ms before expiry succeeds once; replay fails
  current = new Date(pending.approvalExpiresAt.getTime() - 1);
  const approved = await store.approve({
    ownerId: "user-1", taskId: created.id, taskVersion: pending.taskVersion, suppliedDigest: pending.approvalDigest
  });
  assert.equal(approved.status, "approved");
  await assert.rejects(store.approve({
    ownerId: "user-1", taskId: created.id, taskVersion: pending.taskVersion, suppliedDigest: pending.approvalDigest
  }), /does not match/);
});

test("cancel clears active worker lease fields and approval expiry", async () => {
  const pool = createFakePool();
  const store = createPostgresTaskStore({ pool });
  const created = await store.create(validTask());
  const row = pool.tasks.get(created.id);
  row.status = "planning";
  row.worker_lease_token = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  row.worker_lease_expires_at = new Date(Date.now() + 60_000);
  const cancelled = await store.cancel({ ownerId: "user-1", taskId: created.id });
  assert.equal(cancelled.status, "cancelled");
  assert.equal(row.worker_lease_token, null);
  assert.equal(row.worker_lease_expires_at, null);
  assert.equal(row.approval_expires_at, null);
});
