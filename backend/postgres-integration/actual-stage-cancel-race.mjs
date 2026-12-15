import assert from "node:assert/strict";
import pg from "pg";
import { PostgresExecutionStageStore } from "../postgres-execution-stage-store.mjs";

const { Pool } = pg;
const pool = new Pool({
  host: process.env.PGHOST,
  port: Number(process.env.PGPORT || 5432),
  user: process.env.PGUSER,
  password: process.env.PGPASSWORD,
  database: process.env.PGDATABASE,
  max: 5,
  connectionTimeoutMillis: 5000,
  idleTimeoutMillis: 5000
});
const runId = "70000000-0000-4000-8000-000000000002";
const userId = "10000000-0000-4000-8000-000000000001";

try {
  const store = new PostgresExecutionStageStore({ pool });
  const claimed = await store.claimStageAttempt({
    executionRunId: runId,
    userId,
    stageId: "cancel-race",
    workerId: "ci-cancel-race-worker",
    idempotencyKey: "ci-cancel-race-attempt-0002",
    leaseMs: 30000
  });
  assert.equal(claimed.status, "running");
  assert.ok(claimed.leaseToken);

  // Expire both durable lease clocks using PostgreSQL time. A reclaim would
  // succeed if the run remained active, so cancellation is the deciding gate.
  await pool.query(
    "UPDATE task_execution_stage_attempts SET lease_expires_at=now()-interval '1 second' WHERE id=$1 AND status='running'",
    [claimed.id]
  );
  await pool.query(
    "UPDATE task_execution_stages SET lease_expires_at=now()-interval '1 second' WHERE execution_run_id=$1 AND user_id=$2 AND stage_id='cancel-race' AND status='running'",
    [runId, userId]
  );

  // Hold the run lock, mark it cancelling, then race both completion and
  // lease-reclaim against the cancellation transaction on separate connections.
  const cancellation = await pool.connect();
  let completion;
  let retry;
  let heartbeat;
  try {
    await cancellation.query("BEGIN");
    await cancellation.query(
      "SELECT id FROM task_execution_runs WHERE id=$1 AND user_id=$2 FOR UPDATE",
      [runId, userId]
    );
    await cancellation.query(
      "UPDATE task_execution_runs SET status='cancelling',cancel_requested_at=now(),updated_at=now() WHERE id=$1 AND user_id=$2",
      [runId, userId]
    );

    // Attach handlers immediately so expected cancellation errors cannot
    // become unhandled rejections while the run-row lock is held.
    completion = store.completeStageAttempt({
      executionRunId: runId,
      userId,
      stageId: "cancel-race",
      attemptId: claimed.id,
      workerId: "ci-cancel-race-worker",
      leaseToken: claimed.leaseToken,
      resultRef: "ci://cancel-race/result",
      outputDigest: "c".repeat(64)
    }).then(value => ({ value }), error => ({ error }));
    retry = store.claimStageAttempt({
      executionRunId: runId,
      userId,
      stageId: "cancel-race",
      workerId: "ci-cancel-retry-worker",
      idempotencyKey: "ci-cancel-race-retry-0002",
      leaseMs: 30000
    }).then(value => ({ value }), error => ({ error }));
    heartbeat = store.renewStageAttemptLease({
      executionRunId: runId,
      userId,
      stageId: "cancel-race",
      attemptId: claimed.id,
      workerId: "ci-cancel-race-worker",
      leaseToken: claimed.leaseToken,
      leaseMs: 30000
    }).then(value => ({ value }), error => ({ error }));

    await cancellation.query("SELECT pg_sleep(0.2)");
    await cancellation.query("COMMIT");
  } catch (error) {
    await cancellation.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    cancellation.release();
  }

  const completionResult = await completion;
  const retryResult = await retry;
  const heartbeatResult = await heartbeat;
  assert.ok(heartbeatResult.error, "heartbeat must be fenced by cancellation");
  assert.match(heartbeatResult.error.message, /cancellation prevents lease renewal/);
  assert.ok(completionResult.error, "completion must be fenced by cancellation");
  assert.match(completionResult.error.message, /Run is not active/);
  assert.ok(retryResult.error, "lease reclaim must be fenced by cancellation");
  assert.match(retryResult.error.message, /Run is not active or has expired for a stage attempt/);
  const cancelled = await store.cancelIncompleteStages({ executionRunId: runId, userId });
  assert.equal(cancelled.cancelledCount, 1);

  const stages = await store.listForRun({ executionRunId: runId, userId });
  assert.equal(stages.length, 1);
  assert.equal(stages[0].status, "cancelled");
  assert.equal(stages[0].leaseToken, null);
  assert.equal(stages[0].checkpointId, null);

  const attempts = await pool.query(
    "SELECT status,worker_id,lease_token,lease_expires_at,checkpoint_id FROM task_execution_stage_attempts WHERE execution_run_id=$1 AND user_id=$2 AND stage_id='cancel-race'",
    [runId, userId]
  );
  assert.equal(attempts.rows.length, 1);
  assert.equal(attempts.rows[0].status, "cancelled");
  assert.equal(attempts.rows[0].worker_id, null);
  assert.equal(attempts.rows[0].lease_token, null);
  assert.equal(attempts.rows[0].lease_expires_at, null);
  assert.equal(attempts.rows[0].checkpoint_id, null);

  const run = await pool.query(
    "SELECT status FROM task_execution_runs WHERE id=$1 AND user_id=$2",
    [runId, userId]
  );
  assert.equal(run.rows[0].status, "cancelling");
  process.stdout.write("Actual PostgreSQL cancellation/retry race: completion and lease reclaim fenced, attempt and stage cancelled, no replacement attempt or checkpoint issued.\\n");
} finally {
  await pool.end();
}
