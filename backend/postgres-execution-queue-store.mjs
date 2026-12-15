import { createHash } from "node:crypto";

const MAX_LEASE_MS=120000;
const MAX_ATTEMPTS=2;
const MAX_CANDIDATES_PER_CLAIM=32;
const FAILURE_CODE=/^[a-z][a-z0-9_]{0,63}$/;

function digestAssignments(assignments) {
 return createHash("sha256").update(JSON.stringify(assignments),"utf8").digest("hex");
}

async function lockRunAndAuthorization(client,{runId,workerId,allowedStatuses}) {
 const runResult=await client.query(
  `SELECT id,user_id,plan_sha256,assignments,status,expires_at,lease_expires_at,
          worker_id,attempt_count
   FROM task_execution_runs
   WHERE id=$1 AND worker_id=$2 AND status=ANY($3::text[])
     AND lease_expires_at>now() AND expires_at>now()
   FOR UPDATE`,
  [runId,workerId,allowedStatuses]
 );
 const run=runResult.rows[0];
 if(!run)return null;
 const authResult=await client.query(
  `SELECT id,status,plan_sha256,assignment_sha256,expires_at,(expires_at>now()) AS unexpired
   FROM task_execution_authorizations
   WHERE execution_run_id=$1 AND user_id=$2
   FOR UPDATE`,
  [run.id,run.user_id]
 );
 const auth=authResult.rows[0];
 const valid=Boolean(auth&&auth.status==="admitted"&&auth.unexpired===true&&
  String(auth.plan_sha256).trim()===String(run.plan_sha256).trim()&&
  auth.assignment_sha256===digestAssignments(run.assignments));
 return {run,auth,valid};
}

export class PostgresExecutionQueueStore {
 constructor({pool}) {
  if(!pool||typeof pool.query!=="function"||typeof pool.connect!=="function")throw new TypeError("A PostgreSQL pool is required.");
  this.pool=pool;
 }

 // Legacy challenge-verifier admission is intentionally disabled. All new
 // queue admission must pass through PostgresExecutionAdmissionStore.admit().
 async enqueueConfirmed() {
  throw new Error("Legacy queue admission is disabled; use atomic durable execution admission.");
 }

 async claimNext({workerId,leaseMs=MAX_LEASE_MS}) {
  if(typeof workerId!=="string"||!workerId.trim()||workerId.length>128)throw new TypeError("Valid worker id required.");
  if(!Number.isInteger(leaseMs)||leaseMs<1000||leaseMs>MAX_LEASE_MS)throw new RangeError("Lease must be between 1 and 120 seconds.");
  const client=await this.pool.connect();
  try {
   await client.query("BEGIN");
   for(let attempt=0;attempt<MAX_CANDIDATES_PER_CLAIM;attempt++){
    const candidateResult=await client.query(
     `SELECT r.*
      FROM task_execution_runs r
      WHERE r.status='queued' AND r.expires_at>now() AND r.attempt_count<$1
        AND COALESCE(r.next_attempt_at,r.created_at)<=now()
      ORDER BY COALESCE(r.next_attempt_at,r.created_at),r.created_at
      FOR UPDATE OF r SKIP LOCKED LIMIT 1`,
     [MAX_ATTEMPTS]
    );
    const run=candidateResult.rows[0];
    if(!run)break;
    const authResult=await client.query(
     `SELECT id,status,plan_sha256,assignment_sha256,expires_at,(expires_at>now()) AS unexpired
      FROM task_execution_authorizations
      WHERE execution_run_id=$1 AND user_id=$2
      FOR UPDATE`,
     [run.id,run.user_id]
    );
    const auth=authResult.rows[0];
    const valid=Boolean(auth&&auth.status==="admitted"&&new Date(auth.expires_at).getTime()>Date.now()&&
     String(auth.plan_sha256).trim()===String(run.plan_sha256).trim()&&
     auth.assignment_sha256===digestAssignments(run.assignments));
    if(!valid){
     await client.query(
      `UPDATE task_execution_runs
       SET status='failed',failed_at=now(),failure_code='execution_authorization_invalid',
           worker_id=NULL,lease_expires_at=NULL,updated_at=now()
       WHERE id=$1 AND user_id=$2 AND status='queued'`,
      [run.id,run.user_id]
     );
     continue;
    }
    const claimed=await client.query(
     `UPDATE task_execution_runs
      SET status='running',worker_id=$1,attempt_count=attempt_count+1,
          started_at=COALESCE(started_at,now()),
          lease_expires_at=LEAST(now()+($2::int*interval '1 millisecond'),expires_at),
          heartbeat_at=now(),updated_at=now()
      WHERE id=$3 AND user_id=$4 AND status='queued'
      RETURNING id,task_id,user_id,github_account_id,repository_id,
       repository_full_name,plan_sha256,assignments,status,attempt_count,
       worker_id,lease_expires_at,expires_at`,
     [workerId,leaseMs,run.id,run.user_id]
    );
    await client.query("COMMIT");
    return claimed.rows[0]?Object.freeze({...claimed.rows[0]}):null;
   }
   await client.query("COMMIT");
   return null;
  }catch(error){
   try{await client.query("ROLLBACK");}catch{}
   throw error;
  }finally{client.release();}
 }

 async heartbeat({runId,workerId,leaseMs=MAX_LEASE_MS}) {
  if(!Number.isInteger(leaseMs)||leaseMs<1000||leaseMs>MAX_LEASE_MS)throw new RangeError("Lease must be between 1 and 120 seconds.");
  const client=await this.pool.connect();
  try{
   await client.query("BEGIN");
   const locked=await lockRunAndAuthorization(client,{runId,workerId,allowedStatuses:["running"]});
   if(!locked){await client.query("COMMIT");return null;}
   if(!locked.valid){
    await client.query(
     `UPDATE task_execution_runs SET status='cancelled',cancelled_at=now(),
       worker_id=NULL,lease_expires_at=NULL,updated_at=now()
      WHERE id=$1 AND user_id=$2 AND worker_id=$3 AND status='running'`,
     [runId,locked.run.user_id,workerId]
    );
    await client.query("COMMIT");return null;
   }
   const r=await client.query(
    `UPDATE task_execution_runs SET heartbeat_at=now(),
      lease_expires_at=LEAST(now()+($3::int*interval '1 millisecond'),expires_at),updated_at=now()
     WHERE id=$1 AND worker_id=$2 AND status='running'
       AND lease_expires_at>now() AND expires_at>now()
     RETURNING id,lease_expires_at`,
    [runId,workerId,leaseMs]
   );
   await client.query("COMMIT");
   return r.rows[0]?Object.freeze({...r.rows[0]}):null;
  }catch(error){try{await client.query("ROLLBACK");}catch{}throw error;}
  finally{client.release();}
 }

 async cancellationRequested({runId,workerId}) {
  const r=await this.pool.query(
   `SELECT r.status,a.status AS authorization_status,a.expires_at AS authorization_expires_at,
     a.plan_sha256 AS authorization_plan_sha256,a.assignment_sha256 AS authorization_assignment_sha256,\n     (a.expires_at>now()) AS authorization_live,
     r.plan_sha256,r.assignments
    FROM task_execution_runs r
    LEFT JOIN task_execution_authorizations a
      ON a.execution_run_id=r.id AND a.user_id=r.user_id
    WHERE r.id=$1 AND r.worker_id=$2 AND r.status IN ('running','cancelling') LIMIT 1`,
   [runId,workerId]
  );
  const row=r.rows[0];
  if(!row)return true;
  if(row.status==="cancelling")return true;
  return row.authorization_status!=="admitted"||
   row.authorization_live!==true||
   String(row.authorization_plan_sha256||"").trim()!==String(row.plan_sha256).trim()||
   row.authorization_assignment_sha256!==digestAssignments(row.assignments);
 }

 async cancelForUser({userId,runId}) {
  const r=await this.pool.query("UPDATE task_execution_runs SET status=CASE WHEN status='queued' THEN 'cancelled' ELSE 'cancelling' END,cancel_requested_at=now(),cancelled_at=CASE WHEN status='queued' THEN now() ELSE cancelled_at END,worker_id=CASE WHEN status='queued' THEN NULL ELSE worker_id END,lease_expires_at=CASE WHEN status='queued' THEN NULL ELSE lease_expires_at END,updated_at=now() WHERE user_id=$1 AND id=$2 AND status IN ('queued','running') RETURNING id,status",[userId,runId]);
  return r.rows[0]?Object.freeze({...r.rows[0]}):null;
 }

 async finish({runId,workerId,success,failureCode="worker_failed"}) {
  if(typeof success!=="boolean")throw new TypeError("success must be boolean.");
  if(!success&&!FAILURE_CODE.test(failureCode))throw new TypeError("Safe failure code required.");
  const client=await this.pool.connect();
  try{
   await client.query("BEGIN");
   const locked=await lockRunAndAuthorization(client,{runId,workerId,allowedStatuses:["running","cancelling"]});
   if(!locked){await client.query("COMMIT");return null;}
   if(!locked.valid){
    const cancelled=await client.query(
     `UPDATE task_execution_runs SET status='cancelled',cancelled_at=now(),
       worker_id=NULL,lease_expires_at=NULL,updated_at=now()
      WHERE id=$1 AND user_id=$2 AND worker_id=$3 AND status IN ('running','cancelling')
      RETURNING id,status,attempt_count,failure_code,next_attempt_at`,
     [runId,locked.run.user_id,workerId]
    );
    await client.query("COMMIT");
    return cancelled.rows[0]?Object.freeze({...cancelled.rows[0]}):null;
   }
   const r=await client.query(
    `UPDATE task_execution_runs SET
     status=CASE WHEN status='cancelling' THEN 'cancelled' WHEN $3 THEN 'completed' WHEN attempt_count<$4 AND expires_at>now() THEN 'queued' ELSE 'failed' END,
     cancelled_at=CASE WHEN status='cancelling' THEN now() ELSE cancelled_at END,
     completed_at=CASE WHEN status='running' AND $3 THEN now() ELSE completed_at END,
     failed_at=CASE WHEN status='running' AND NOT $3 AND (attempt_count >= $4 OR expires_at<=now()) THEN now() ELSE failed_at END,
     failure_code=CASE WHEN status='running' AND NOT $3 THEN $5 ELSE NULL END,
     next_attempt_at=CASE WHEN status='running' AND NOT $3 AND attempt_count<$4 AND expires_at>now() THEN now()+interval '10 seconds' ELSE next_attempt_at END,
     worker_id=NULL,lease_expires_at=NULL,updated_at=now()
     WHERE id=$1 AND worker_id=$2 AND status IN ('running','cancelling') AND lease_expires_at>now()
       AND (NOT $3 OR (EXISTS (SELECT 1 FROM task_execution_stages s WHERE s.execution_run_id=task_execution_runs.id AND s.user_id=task_execution_runs.user_id)
        AND NOT EXISTS (SELECT 1 FROM task_execution_stages s WHERE s.execution_run_id=task_execution_runs.id AND s.user_id=task_execution_runs.user_id AND s.status<>'completed')))
     RETURNING id,status,attempt_count,failure_code,next_attempt_at`,
    [runId,workerId,success,MAX_ATTEMPTS,failureCode]
   );
   await client.query("COMMIT");
   return r.rows[0]?Object.freeze({...r.rows[0]}):null;
  }catch(error){try{await client.query("ROLLBACK");}catch{}throw error;}
  finally{client.release();}
 }
}
