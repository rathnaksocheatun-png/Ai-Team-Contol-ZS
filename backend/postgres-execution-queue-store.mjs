const MAX_LEASE_MS=120000;
const MAX_ATTEMPTS=2;
const FAILURE_CODE=/^[a-z][a-z0-9_]{0,63}$/;
export class PostgresExecutionQueueStore {
 constructor({pool,verifyExecutionConfirmation}) {
  if(!pool||typeof pool.query!=="function"||typeof pool.connect!=="function")throw new TypeError("A PostgreSQL pool is required.");
  if(typeof verifyExecutionConfirmation!=="function")throw new TypeError("A trusted execution-confirmation verifier is required.");
  this.pool=pool;this.verifyExecutionConfirmation=verifyExecutionConfirmation;
 }
 async enqueueConfirmed({userId,runId,confirmation}) {
  if(typeof userId!=="string"||!userId.trim()||typeof runId!=="string"||!runId.trim())throw new TypeError("Owner and run identifiers are required.");
  const verified=await this.verifyExecutionConfirmation({userId,runId,confirmation});
  if(verified!==true)throw new Error("Explicit execution confirmation is required.");
  const r=await this.pool.query("UPDATE task_execution_runs SET status='queued',updated_at=now(),next_attempt_at=now() WHERE user_id=$1 AND id=$2 AND status='awaiting_execution_confirmation' AND expires_at>now() RETURNING id,status,attempt_count,next_attempt_at,expires_at",[userId,runId]);
  if(!r.rows[0])throw new Error("Run is unavailable, expired, or already queued.");
  return Object.freeze({...r.rows[0]});
 }
 async claimNext({workerId,leaseMs=MAX_LEASE_MS}) {
  if(typeof workerId!=="string"||!workerId.trim()||workerId.length>128)throw new TypeError("Valid worker id required.");
  if(!Number.isInteger(leaseMs)||leaseMs<1000||leaseMs>MAX_LEASE_MS)throw new RangeError("Lease must be between 1 and 120 seconds.");
  const sql=`WITH candidate AS (
   SELECT id FROM task_execution_runs
   WHERE status='queued' AND expires_at>now() AND attempt_count<$2
     AND COALESCE(next_attempt_at,created_at)<=now()
   ORDER BY COALESCE(next_attempt_at,created_at),created_at
   FOR UPDATE SKIP LOCKED LIMIT 1
  )
  UPDATE task_execution_runs AS r
  SET status='running',worker_id=$1,attempt_count=r.attempt_count+1,
      started_at=COALESCE(r.started_at,now()),
      lease_expires_at=LEAST(now()+($3::int * interval '1 millisecond'),r.expires_at),
      heartbeat_at=now(),updated_at=now()
  FROM candidate WHERE r.id=candidate.id
  RETURNING r.id,r.task_id,r.user_id,r.github_account_id,r.repository_id,
    r.repository_full_name,r.plan_sha256,r.assignments,r.status,r.attempt_count,
    r.worker_id,r.lease_expires_at,r.expires_at`;
  const r=await this.pool.query(sql,[workerId,MAX_ATTEMPTS,leaseMs]);
  return r.rows[0]?Object.freeze({...r.rows[0]}):null;
 }
 async heartbeat({runId,workerId,leaseMs=MAX_LEASE_MS}) {
  if(!Number.isInteger(leaseMs)||leaseMs<1000||leaseMs>MAX_LEASE_MS)throw new RangeError("Lease must be between 1 and 120 seconds.");
  const r=await this.pool.query("UPDATE task_execution_runs SET heartbeat_at=now(),lease_expires_at=LEAST(now()+($3::int * interval '1 millisecond'),expires_at),updated_at=now() WHERE id=$1 AND worker_id=$2 AND status='running' AND lease_expires_at>now() AND expires_at>now() RETURNING id,lease_expires_at",[runId,workerId,leaseMs]);
  return r.rows[0]?Object.freeze({...r.rows[0]}):null;
 }
 async cancellationRequested({runId,workerId}) {
  const r=await this.pool.query("SELECT status FROM task_execution_runs WHERE id=$1 AND worker_id=$2 AND status IN ('running','cancelling') LIMIT 1",[runId,workerId]);
  return r.rows[0]?.status==="cancelling";
 }
 async cancelForUser({userId,runId}) {
  const r=await this.pool.query("UPDATE task_execution_runs SET status=CASE WHEN status='queued' THEN 'cancelled' ELSE 'cancelling' END,cancel_requested_at=now(),cancelled_at=CASE WHEN status='queued' THEN now() ELSE cancelled_at END,worker_id=CASE WHEN status='queued' THEN NULL ELSE worker_id END,lease_expires_at=CASE WHEN status='queued' THEN NULL ELSE lease_expires_at END,updated_at=now() WHERE user_id=$1 AND id=$2 AND status IN ('queued','running') RETURNING id,status",[userId,runId]);
  return r.rows[0]?Object.freeze({...r.rows[0]}):null;
 }
 async finish({runId,workerId,success,failureCode="worker_failed"}) {
  if(typeof success!=="boolean")throw new TypeError("success must be boolean.");
  if(!success&&!FAILURE_CODE.test(failureCode))throw new TypeError("Safe failure code required.");
  const r=await this.pool.query(`UPDATE task_execution_runs SET
   status=CASE WHEN status='cancelling' THEN 'cancelled' WHEN $3 THEN 'completed' WHEN attempt_count<$4 AND expires_at>now() THEN 'queued' ELSE 'failed' END,
   cancelled_at=CASE WHEN status='cancelling' THEN now() ELSE cancelled_at END,
   completed_at=CASE WHEN status='running' AND $3 THEN now() ELSE completed_at END,
   failed_at=CASE WHEN status='running' AND NOT $3 AND (attempt_count >= $4 OR expires_at<=now()) THEN now() ELSE failed_at END,
   failure_code=CASE WHEN status='running' AND NOT $3 THEN $5 ELSE NULL END,
   next_attempt_at=CASE WHEN status='running' AND NOT $3 AND attempt_count<$4 AND expires_at>now() THEN now()+interval '10 seconds' ELSE next_attempt_at END,
   worker_id=NULL,lease_expires_at=NULL,updated_at=now()
   WHERE id=$1 AND worker_id=$2 AND status IN ('running','cancelling') AND lease_expires_at>now()\n     AND (NOT $3 OR (EXISTS (SELECT 1 FROM task_execution_stages s WHERE s.execution_run_id=task_execution_runs.id AND s.user_id=task_execution_runs.user_id)\n       AND NOT EXISTS (SELECT 1 FROM task_execution_stages s WHERE s.execution_run_id=task_execution_runs.id AND s.user_id=task_execution_runs.user_id AND s.status<>'completed')))\n   RETURNING id,status,attempt_count,failure_code,next_attempt_at`,
   [runId,workerId,success,MAX_ATTEMPTS,failureCode]);
  return r.rows[0]?Object.freeze({...r.rows[0]}):null;
 }
}
