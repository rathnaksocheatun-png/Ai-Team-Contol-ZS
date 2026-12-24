import { randomUUID } from "node:crypto";
import { canTransitionTask } from "../task-state.mjs";
import { createTaskApprovalDigest, matchesTaskApprovalDigest } from "../security/task-approval-digest.mjs";

const MAX_DESCRIPTION = 8000;
const MAX_PLAN_BYTES = 128 * 1024;

function validateText(value, name, max) {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new TypeError(name + " is required and must be at most " + max + " characters.");
  }
  return value.trim();
}

function mapTask(row) {
  if (!row) return null;
  return Object.freeze({
    id: row.id,
    ownerId: row.owner_id,
    githubAccountId: row.github_account_id,
    githubLogin: row.github_login,
    repository: row.repository,
    description: row.description,
    status: row.status,
    taskVersion: row.task_version,
    plan: row.plan,
    approvalDigest: row.approval_digest,
    approvalExpiresAt: row.approval_expires_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  });
}

const DEFAULT_APPROVAL_TTL_MS = 24 * 60 * 60 * 1000;

async function withTransaction(pool, action) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await action(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

function validatePool(pool) {
  if (!pool || typeof pool.connect !== "function") {
    throw new TypeError("A PostgreSQL pool with connect() is required for transactional task storage.");
  }
}

export function createPostgresTaskStore({ pool, now = () => new Date(), approvalTtlMs = DEFAULT_APPROVAL_TTL_MS }) {
  validatePool(pool);
  if (typeof now !== "function") throw new TypeError("now must be a function.");
  if (!Number.isSafeInteger(approvalTtlMs) || approvalTtlMs < 1_000 || approvalTtlMs > 7 * 24 * 60 * 60 * 1000) {
    throw new TypeError("approvalTtlMs must be between 1 second and 7 days.");
  }

  async function audit(client, { ownerId, taskId, eventType, payload = {} }) {
    await client.query(
      "INSERT INTO aitcc_task_audit_events (event_id, owner_id, task_id, event_type, payload) VALUES ($1, $2, $3, $4, $5::jsonb)",
      [randomUUID(), ownerId, taskId, eventType, JSON.stringify(payload)]
    );
  }

  async function getWithClient(client, ownerId, taskId, lock = false) {
    const result = await client.query(
      "SELECT * FROM aitcc_tasks WHERE owner_id = $1 AND id = $2" + (lock ? " FOR UPDATE" : ""),
      [ownerId, taskId]
    );
    return result.rows[0] ?? null;
  }

  return Object.freeze({
    async create({ ownerId, githubAccountId, githubLogin, repository, description, idempotencyKey = randomUUID() }) {
      validateText(ownerId, "ownerId", 256);
      validateText(githubLogin, "githubLogin", 39);
      validateText(description, "description", MAX_DESCRIPTION);
      if (!/^\d{1,20}$/.test(String(githubAccountId))) throw new TypeError("A valid GitHub account ID is required.");
      if (typeof repository !== "string" || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository) || repository.includes("..")) {
        throw new TypeError("An explicit owner/repository is required.");
      }
      if (typeof idempotencyKey !== "string" || !/^[a-f0-9-]{36}$/.test(idempotencyKey)) {
        throw new TypeError("A UUID idempotency key is required.");
      }

      return withTransaction(pool, async client => {
        const id = randomUUID();
        const result = await client.query(
          `INSERT INTO aitcc_tasks
            (id, owner_id, github_account_id, github_login, repository, description, status, task_version, idempotency_key)
           VALUES ($1, $2, $3, $4, $5, $6, 'queued', 1, $7)
           ON CONFLICT (owner_id, idempotency_key) DO NOTHING
           RETURNING *`,
          [id, ownerId, String(githubAccountId), githubLogin, repository, description, idempotencyKey]
        );
        let row = result.rows[0] ?? null;
        if (!row) {
          const existing = await client.query(
            "SELECT * FROM aitcc_tasks WHERE owner_id = $1 AND idempotency_key = $2",
            [ownerId, idempotencyKey]
          );
          row = existing.rows[0] ?? null;
          if (!row || row.github_account_id !== String(githubAccountId) ||
              row.repository !== repository || row.description !== description) {
            throw new Error("Idempotency key was already used for a different task.");
          }
          return mapTask(row);
        }
        await audit(client, {
          ownerId,
          taskId: row.id,
          eventType: "task.created",
          payload: { status: "queued", githubAccountId: String(githubAccountId), repository }
        });
        return mapTask(row);
      });
    },

    async get(ownerId, taskId) {
      const result = await pool.query(
        "SELECT * FROM aitcc_tasks WHERE owner_id = $1 AND id = $2",
        [ownerId, taskId]
      );
      return mapTask(result.rows[0] ?? null);
    },

    async list(ownerId, limit = 30) {
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new TypeError("Task list limit must be between 1 and 100.");
      const result = await pool.query(
        "SELECT * FROM aitcc_tasks WHERE owner_id = $1 ORDER BY created_at DESC LIMIT $2",
        [ownerId, limit]
      );
      return Object.freeze(result.rows.map(mapTask));
    },

    async transition({ ownerId, taskId, nextStatus }) {
      return withTransaction(pool, async client => {
        const row = await getWithClient(client, ownerId, taskId, true);
        if (!row) return null;
        if (["awaiting_approval", "approved", "executing", "verifying", "completed"].includes(nextStatus)) {
          throw new Error("This transition requires a dedicated approval or worker operation.");
        }
        if (!canTransitionTask(row.status, nextStatus)) {
          throw new Error("Invalid task transition: " + row.status + " -> " + nextStatus + ".");
        }
        const updated = await client.query(
          "UPDATE aitcc_tasks SET status = $1, task_version = task_version + 1, updated_at = now() WHERE owner_id = $2 AND id = $3 AND task_version = $4 RETURNING *",
          [nextStatus, ownerId, taskId, row.task_version]
        );
        if (!updated.rows[0]) throw new Error("Task changed concurrently; reload before retrying.");
        await audit(client, { ownerId, taskId, eventType: "task." + nextStatus, payload: { from: row.status, to: nextStatus } });
        return mapTask(updated.rows[0]);
      });
    },

    async setPlanForApproval({ ownerId, taskId, plan, expiresAt = null }) {
      if (!plan || typeof plan !== "object" || Array.isArray(plan)) throw new TypeError("A JSON task plan is required.");
      if (Buffer.byteLength(JSON.stringify(plan), "utf8") > MAX_PLAN_BYTES) throw new TypeError("Task plan exceeds 128 KiB.");
      const currentTime = now();
      if (!(currentTime instanceof Date) || Number.isNaN(currentTime.getTime())) throw new TypeError("A valid clock is required.");
      const approvalExpiresAt = expiresAt === null ? new Date(currentTime.getTime() + approvalTtlMs) : new Date(expiresAt);
      if (Number.isNaN(approvalExpiresAt.getTime()) || approvalExpiresAt.getTime() <= currentTime.getTime()) {
        throw new TypeError("Approval expiry must be a valid future timestamp.");
      }
      return withTransaction(pool, async client => {
        const row = await getWithClient(client, ownerId, taskId, true);
        if (!row) return null;
        if (row.status !== "planning") throw new Error("A plan can only be submitted while the task is planning.");
        const nextVersion = row.task_version + 1;
        const digest = createTaskApprovalDigest({
          ownerId,
          githubAccountId: row.github_account_id,
          repository: row.repository,
          taskId,
          taskVersion: nextVersion,
          plan
        });
        const updated = await client.query(
          "UPDATE aitcc_tasks SET status = 'awaiting_approval', plan = $1::jsonb, approval_digest = $2, approval_expires_at = $7, task_version = $3, worker_lease_token = NULL, worker_lease_expires_at = NULL, updated_at = now() WHERE owner_id = $4 AND id = $5 AND status = 'planning' AND task_version = $6 RETURNING *",
          [JSON.stringify(plan), digest, nextVersion, ownerId, taskId, row.task_version, approvalExpiresAt.toISOString()]
        );
        if (!updated.rows[0]) throw new Error("Task changed concurrently; reload before retrying.");
        await audit(client, { ownerId, taskId, eventType: "task.awaiting_approval", payload: { taskVersion: nextVersion, planDigest: digest, approvalExpiresAt: approvalExpiresAt.toISOString() } });
        return mapTask(updated.rows[0]);
      });
    },

    async approve({ ownerId, taskId, taskVersion, suppliedDigest }) {
      const currentTime = now();
      if (!(currentTime instanceof Date) || Number.isNaN(currentTime.getTime())) throw new TypeError("A valid clock is required.");
      return withTransaction(pool, async client => {
        const row = await getWithClient(client, ownerId, taskId, true);
        if (!row) return null;
        if (row.status !== "awaiting_approval" || row.task_version !== taskVersion ||
            !matchesTaskApprovalDigest(row.approval_digest, suppliedDigest)) {
          throw new Error("Approval does not match the current task plan version.");
        }
        if (row.approval_expires_at !== null && row.approval_expires_at !== undefined) {
          const expiresAt = row.approval_expires_at instanceof Date ? row.approval_expires_at : new Date(row.approval_expires_at);
          if (Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() <= currentTime.getTime()) {
            throw new Error("Approval window has expired; regenerate the plan before approving.");
          }
        }
        const updated = await client.query(
          "UPDATE aitcc_tasks SET status = 'approved', approval_expires_at = NULL, task_version = task_version + 1, updated_at = now() WHERE owner_id = $1 AND id = $2 AND status = 'awaiting_approval' AND task_version = $3 AND approval_digest = $4 AND (approval_expires_at IS NULL OR approval_expires_at > $5::timestamptz) RETURNING *",
          [ownerId, taskId, taskVersion, suppliedDigest, currentTime.toISOString()]
        );
        if (!updated.rows[0]) throw new Error("Task changed concurrently or expired; reload before approving.");
        await audit(client, { ownerId, taskId, eventType: "task.approved", payload: { taskVersion: updated.rows[0].task_version } });
        return mapTask(updated.rows[0]);
      });
    },

    async cancel({ ownerId, taskId }) {
      // Avoid dynamic method binding so a detached method reference is safe.
      return withTransaction(pool, async client => {
        const row = await getWithClient(client, ownerId, taskId, true);
        if (!row) return null;
        if (!canTransitionTask(row.status, "cancelled")) {
          throw new Error("Invalid task transition: " + row.status + " -> cancelled.");
        }
        const updated = await client.query(
          "UPDATE aitcc_tasks SET status = 'cancelled', worker_lease_token = NULL, worker_lease_expires_at = NULL, approval_expires_at = NULL, task_version = task_version + 1, updated_at = now() WHERE owner_id = $1 AND id = $2 AND task_version = $3 AND status = $4 RETURNING *",
          [ownerId, taskId, row.task_version, row.status]
        );
        if (!updated.rows[0]) throw new Error("Task changed concurrently; reload before cancelling.");
        await audit(client, { ownerId, taskId, eventType: "task.cancelled", payload: { from: row.status, to: "cancelled" } });
        return mapTask(updated.rows[0]);
      });
    }
  });
}
