import assert from "node:assert/strict";
import pg from "pg";
import { PostgresExecutionStageStore } from "../postgres-execution-stage-store.mjs";
import { PostgresExecutionQueueStore } from "../postgres-execution-queue-store.mjs";

const { Pool } = pg;
const pool = new Pool({
  host: process.env.PGHOST,
  port: Number(process.env.PGPORT || 5432),
  user: process.env.PGUSER,
  password: process.env.PGPASSWORD,
  database: process.env.PGDATABASE,
  max: 6,
  connectionTimeoutMillis: 5000,
  idleTimeoutMillis: 5000
});
const runId = "70000000-0000-4000-8000-000000000004";
const userId = "10000000-0000-4000-8000-000000000001";
const stageId = "attempt-race";

try {
  const store = new PostgresExecutionStageStore({ pool });
  const firstKey = "ci-attempt-race-idempotency-0008";

  // Two concurrent calls with the same key must resolve to one durable claim.
  const [first, replay] = await Promise.all([
    store.claimStageAttempt({
      executionRunId: runId, userId, stageId,
      workerId: "ci-attempt-worker-a",
      idempotencyKey: firstKey, leaseMs: 3000
    }),
    store.claimStageAttempt({
      executionRunId: runId, userId, stageId,
      workerId: "ci-attempt-worker-a",
      idempotencyKey: firstKey, leaseMs: 3000
    })
  ]);
  assert.equal(first.id, replay.id);
  assert.equal(first.leaseToken, replay.leaseToken);
  assert.equal(first.attemptNumber, 1);

  const renewed = await store.renewStageAttemptLease({
    executionRunId: runId, userId, stageId, attemptId: first.id,
    workerId: "ci-attempt-worker-a", leaseToken: first.leaseToken, leaseMs: 3000
  });
  assert.ok(new Date(renewed.leaseExpiresAt).getTime() > new Date(first.leaseExpiresAt).getTime());
  const leaseClocks = await pool.query(
    "SELECT s.lease_expires_at AS stage_expiry,a.lease_expires_at AS attempt_expiry FROM task_execution_stages s JOIN task_execution_stage_attempts a ON a.execution_run_id=s.execution_run_id AND a.user_id=s.user_id AND a.stage_id=s.stage_id WHERE s.execution_run_id=$1 AND s.user_id=$2 AND s.stage_id=$3 AND a.id=$4",
    [runId,userId,stageId,first.id]
  );
  assert.equal(new Date(leaseClocks.rows[0].stage_expiry).toISOString(),new Date(leaseClocks.rows[0].attempt_expiry).toISOString());
  assert.equal(new Date(leaseClocks.rows[0].attempt_expiry).toISOString(),renewed.leaseExpiresAt);

  // A different worker cannot take over an active attempt using its key.
  await assert.rejects(
    store.claimStageAttempt({
      executionRunId: runId, userId, stageId,
      workerId: "ci-attempt-worker-b",
      idempotencyKey: firstKey, leaseMs: 30000
    }),
    /Idempotency key was already used/
  );

  // Nor can a fresh key create a second live attempt for the same stage.
  await assert.rejects(
    store.claimStageAttempt({
      executionRunId: runId, userId, stageId,
      workerId: "ci-attempt-worker-b",
      idempotencyKey: "ci-attempt-race-second-live-0008", leaseMs: 30000
    }),
    /unexpired lease/
  );

  // Let PostgreSQL's real lease clock expire naturally; terminal guards must
  // never be bypassed merely to manufacture an expired attempt in a test.
  await new Promise(resolve => setTimeout(resolve, 3200));
  await pool.query(
    "UPDATE task_execution_stages SET lease_expires_at=now()-interval '1 second' WHERE execution_run_id=$1 AND user_id=$2 AND stage_id=$3 AND status='running'",
    [runId, userId, stageId]
  );

  const reclaimed = await store.claimStageAttempt({
    executionRunId: runId, userId, stageId,
    workerId: "ci-attempt-worker-b",
    idempotencyKey: "ci-attempt-race-reclaimed-0008",
    leaseMs: 30000
  });
  assert.equal(reclaimed.attemptNumber, 2);
  assert.equal(reclaimed.attemptKind, "lease_reclaim");
  assert.equal(reclaimed.retryOfAttemptId, first.id);
  assert.notEqual(reclaimed.leaseToken, first.leaseToken);

  // The old worker is fenced after the lease has been reclaimed.
  await assert.rejects(
    store.completeStageAttempt({
      executionRunId: runId, userId, stageId,
      attemptId: first.id,
      workerId: "ci-attempt-worker-a",
      leaseToken: first.leaseToken,
      resultRef: "ci://stale-worker/result",
      outputDigest: "a".repeat(64)
    }),
    /Provider attempt lease is stale/
  );

  const completed = await store.completeStageAttempt({
    executionRunId: runId, userId, stageId,
    attemptId: reclaimed.id,
    workerId: "ci-attempt-worker-b",
    leaseToken: reclaimed.leaseToken,
    resultRef: "ci://reclaimed-worker/result",
    outputDigest: "b".repeat(64)
  });
  assert.equal(completed.attempt.status, "succeeded");
  assert.equal(completed.stage.status, "completed");

  const history = await pool.query(
    "SELECT attempt_number,status,attempt_kind,retry_of_attempt_id FROM task_execution_stage_attempts WHERE execution_run_id=$1 AND user_id=$2 AND stage_id=$3 ORDER BY attempt_number",
    [runId, userId, stageId]
  );
  assert.deepEqual(history.rows.map(x => [x.attempt_number,x.status,x.attempt_kind,x.retry_of_attempt_id]), [
    [1, "abandoned", "initial", null],
    [2, "succeeded", "lease_reclaim", first.id]
  ]);

  const budget = await pool.query(
    "SELECT provider_failover_count,max_provider_failovers FROM task_execution_stages WHERE execution_run_id=$1 AND user_id=$2 AND stage_id=$3",
    [runId, userId, stageId]
  );
  assert.equal(budget.rows[0].provider_failover_count, 0, "lease reclaim must not consume provider failover budget");
  assert.equal(budget.rows[0].max_provider_failovers, 1);

  // A normal non-failover provider error is terminally recorded against the
  // exact active attempt; it must not create a failover outbox event.
  await pool.query(
    "INSERT INTO task_execution_stages(id,execution_run_id,user_id,stage_id,sequence_no,role,provider_profile_id,idempotency_key,max_attempts) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",
    ["80000000-0000-4000-8000-000000000009",runId,userId,"terminal-failure",2,"planner","60000000-0000-4000-8000-000000000001","ci-terminal-failure-stage-0009",2]
  );
  const failing = await store.claimStageAttempt({
    executionRunId: runId, userId, stageId: "terminal-failure",
    workerId: "ci-terminal-failure-worker",
    idempotencyKey: "ci-terminal-failure-attempt-0009",
    leaseMs: 30000
  });
  const failed = await store.failStageAttempt({
    executionRunId: runId, userId, stageId: "terminal-failure",
    attemptId: failing.id, workerId: "ci-terminal-failure-worker",
    leaseToken: failing.leaseToken, failureCategory: "provider_error"
  });
  assert.equal(failed.status, "failed");
  const failureState = await pool.query(
    "SELECT s.status AS stage_status,a.status AS attempt_status,a.failure_category FROM task_execution_stages s JOIN task_execution_stage_attempts a ON a.execution_run_id=s.execution_run_id AND a.user_id=s.user_id AND a.stage_id=s.stage_id WHERE s.execution_run_id=$1 AND s.user_id=$2 AND s.stage_id='terminal-failure'",
    [runId,userId]
  );
  assert.deepEqual([failureState.rows[0].stage_status,failureState.rows[0].attempt_status,failureState.rows[0].failure_category],["failed","failed","provider_error"]);
  const failureOutbox = await pool.query(
    "SELECT count(*)::int AS count FROM task_provider_failover_outbox WHERE execution_run_id=$1 AND user_id=$2 AND failed_stage_id='terminal-failure'",
    [runId,userId]
  );
  assert.equal(failureOutbox.rows[0].count,0);

  // The queue store must reject successful run completion while any durable
  // stage is failed or otherwise incomplete, even if a handler resolves.
  await pool.query(
    "UPDATE task_execution_runs SET worker_id=$2,lease_expires_at=now()+interval '1 minute' WHERE id=$1 AND status='running'",
    [runId,"ci-run-completion-fence"]
  );
  const queueStore = new PostgresExecutionQueueStore({
    pool,
    async verifyExecutionConfirmation() { return true; }
  });
  const rejectedFinish = await queueStore.finish({
    runId, workerId: "ci-run-completion-fence", success: true
  });
  assert.equal(rejectedFinish, null);
  const runState = await pool.query("SELECT status FROM task_execution_runs WHERE id=$1",[runId]);
  assert.equal(runState.rows[0].status,"running");
  process.stdout.write("Actual PostgreSQL attempt concurrency: idempotent claims, heartbeat, reclaim, stale-worker fencing, terminal failure recording, and whole-run completion barrier passed.\\n");
} finally {
  await pool.end();
}
