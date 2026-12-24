import { randomUUID } from "node:crypto";
import { createTaskApprovalDigest } from "../security/task-approval-digest.mjs";
const MAX_PLAN_BYTES = 128 * 1024;
const DEFAULT_APPROVAL_TTL_MS = 24 * 60 * 60 * 1000;
function validatePlan(plan) {
  if (!plan || typeof plan !== "object" || Array.isArray(plan)) throw new TypeError("A JSON planning result is required.");
  if (Buffer.byteLength(JSON.stringify(plan), "utf8") > MAX_PLAN_BYTES) throw new TypeError("Task plan exceeds 128 KiB.");
}
async function transaction(pool, callback) {
  const client = await pool.connect();
  try { await client.query("BEGIN"); const result = await callback(client); await client.query("COMMIT"); return result; }
  catch (error) { await client.query("ROLLBACK").catch(() => {}); throw error; }
  finally { client.release(); }
}
export function createPostgresPlanningQueue({ pool, leaseMs = 60_000, maxAttempts = 5, approvalTtlMs = DEFAULT_APPROVAL_TTL_MS }) {
  if (!pool || typeof pool.connect !== "function") throw new TypeError("A transactional PostgreSQL pool is required.");
  if (!Number.isSafeInteger(leaseMs) || leaseMs < 5_000 || leaseMs > 900_000) throw new TypeError("leaseMs must be between 5 seconds and 15 minutes.");
  if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 20) throw new TypeError("maxAttempts must be between 1 and 20.");
  if (!Number.isSafeInteger(approvalTtlMs) || approvalTtlMs < 1_000 || approvalTtlMs > 7 * 24 * 60 * 60 * 1000) throw new TypeError("approvalTtlMs must be between 1 second and 7 days.");
  return Object.freeze({
    async claimNext({ workerId = randomUUID() } = {}) {
      if (typeof workerId !== "string" || !/^[a-f0-9-]{36}$/i.test(workerId)) throw new TypeError("A UUID worker ID is required.");
      return transaction(pool, async client => {
        // Mark expired tasks that have exhausted retries as failed so they cannot remain stuck in planning.
        const exhausted = await client.query(`WITH expired AS (
          SELECT id FROM aitcc_tasks
          WHERE status = 'planning' AND planning_attempts >= $1 AND worker_lease_expires_at <= now()
          FOR UPDATE SKIP LOCKED
        ) UPDATE aitcc_tasks AS task
          SET status='failed', worker_lease_token=NULL, worker_lease_expires_at=NULL,
              task_version=task_version+1, updated_at=now()
          FROM expired WHERE task.id=expired.id
          RETURNING task.id, task.owner_id, task.planning_attempts`, [maxAttempts]);
        for (const failedRow of exhausted.rows) {
          await client.query("INSERT INTO aitcc_task_audit_events (event_id,owner_id,task_id,event_type,payload) VALUES ($1,$2,$3,$4,$5::jsonb)",
            [randomUUID(),failedRow.owner_id,failedRow.id,"task.planning_exhausted",JSON.stringify({attempt:failedRow.planning_attempts})]);
        }
        const result = await client.query(`WITH candidate AS (
          SELECT id FROM aitcc_tasks WHERE planning_attempts < $2
            AND (status = 'queued' OR (status = 'planning' AND worker_lease_expires_at <= now()))
          ORDER BY CASE WHEN status = 'queued' THEN 0 ELSE 1 END, created_at
          FOR UPDATE SKIP LOCKED LIMIT 1
        ) UPDATE aitcc_tasks AS task SET status='planning', worker_lease_token=$1,
          worker_lease_expires_at=now()+($3::double precision * interval '1 millisecond'),
          planning_attempts=planning_attempts+1, task_version=task_version+1, updated_at=now()
          FROM candidate WHERE task.id=candidate.id RETURNING task.*`, [workerId,maxAttempts,leaseMs]);
        const row=result.rows[0]; if(!row) return null;
        await client.query("INSERT INTO aitcc_task_audit_events (event_id,owner_id,task_id,event_type,payload) VALUES ($1,$2,$3,$4,$5::jsonb)",
          [randomUUID(),row.owner_id,row.id,"task.planning_claimed",JSON.stringify({attempt:row.planning_attempts})]);
        return Object.freeze({id:row.id,ownerId:row.owner_id,githubAccountId:row.github_account_id,githubLogin:row.github_login,
          repository:row.repository,description:row.description,status:row.status,taskVersion:row.task_version,
          leaseToken:row.worker_lease_token,leaseExpiresAt:row.worker_lease_expires_at,planningAttempts:row.planning_attempts});
      });
    },
    async savePlan({ownerId,taskId,leaseToken,plan}) {
      validatePlan(plan);
      return transaction(pool,async client=>{
        const selected=await client.query("SELECT * FROM aitcc_tasks WHERE owner_id=$1 AND id=$2 AND status='planning' AND worker_lease_token=$3 AND worker_lease_expires_at>now() FOR UPDATE",[ownerId,taskId,leaseToken]);
        const row=selected.rows[0]; if(!row) return null;
        const version=row.task_version+1;
        const digest=createTaskApprovalDigest({ownerId,githubAccountId:row.github_account_id,repository:row.repository,taskId,taskVersion:version,plan});
        const updated=await client.query(`UPDATE aitcc_tasks SET status='awaiting_approval',plan=$1::jsonb,approval_digest=$2,
          approval_expires_at=now()+($7::double precision * interval '1 millisecond'),
          task_version=$3,worker_lease_token=NULL,worker_lease_expires_at=NULL,updated_at=now()
          WHERE owner_id=$4 AND id=$5 AND status='planning' AND worker_lease_token=$6 RETURNING id,approval_expires_at`,
          [JSON.stringify(plan),digest,version,ownerId,taskId,leaseToken,approvalTtlMs]);
        if(!updated.rows[0]) return null;
        const approvalExpiresAt = updated.rows[0].approval_expires_at ?? null;
        await client.query("INSERT INTO aitcc_task_audit_events (event_id,owner_id,task_id,event_type,payload) VALUES ($1,$2,$3,$4,$5::jsonb)",
          [randomUUID(),ownerId,taskId,"task.awaiting_approval",JSON.stringify({taskVersion:version,planDigest:digest,approvalExpiresAt})]);
        return Object.freeze({id:taskId,ownerId,status:"awaiting_approval",taskVersion:version,plan,approvalDigest:digest,approvalExpiresAt});
      });
    },
    async releaseClaim({ownerId,taskId,leaseToken,reason="planner_error"}) {
      if(typeof reason!=="string"||reason.length>80||!/^[a-z0-9_.-]+$/i.test(reason)) throw new TypeError("A short audit-safe failure code is required.");
      return transaction(pool,async client=>{
        const result=await client.query(`UPDATE aitcc_tasks SET status=CASE WHEN planning_attempts >= $1 THEN 'failed' ELSE 'queued' END,
          worker_lease_token=NULL,worker_lease_expires_at=NULL,task_version=task_version+1,updated_at=now()
          WHERE owner_id=$2 AND id=$3 AND status='planning' AND worker_lease_token=$4 AND worker_lease_expires_at>now()
          RETURNING status,task_version,planning_attempts`,[maxAttempts,ownerId,taskId,leaseToken]);
        const row=result.rows[0]; if(!row) return null;
        await client.query("INSERT INTO aitcc_task_audit_events (event_id,owner_id,task_id,event_type,payload) VALUES ($1,$2,$3,$4,$5::jsonb)",
          [randomUUID(),ownerId,taskId,"task.planning_released",JSON.stringify({status:row.status,attempt:row.planning_attempts,reason})]);
        return Object.freeze({status:row.status,taskVersion:row.task_version});
      });
    }
  });
}
