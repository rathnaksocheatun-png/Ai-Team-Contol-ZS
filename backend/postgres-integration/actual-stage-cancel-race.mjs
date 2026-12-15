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
  max: 4,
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

  // Hold the run lock while transitioning it to cancelling. completeStage
  // starts on a separate pool connection and must wait for this transaction.
  const cancellation = await pool.connect();
  let completion;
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

    completion = store.completeStageAttempt({
      executionRunId: runId,
      userId,
      stageId: "cancel-race",
      attemptId: claimed.id,
      workerId: "ci-cancel-race-worker",
      leaseToken: claimed.leaseToken,
      resultRef: "ci://cancel-race/result",
      outputDigest: "c".repeat(64)
    });

    await cancellation.query("SELECT pg_sleep(0.2)");
    await cancellation.query("COMMIT");
  } catch (error) {
    await cancellation.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    cancellation.release();
  }

  await assert.rejects(completion, /Run is not active/);
  const cancelled = await store.cancelIncompleteStages({ executionRunId: runId, userId });
  assert.equal(cancelled.cancelledCount, 1);

  const stages = await store.listForRun({ executionRunId: runId, userId });
  assert.equal(stages.length, 1);
  assert.equal(stages[0].status, "cancelled");
  assert.equal(stages[0].leaseToken, null);
  assert.equal(stages[0].checkpointId, null);

  const attempts = await pool.query(
    "SELECT status,worker_id,lease_token,lease_expires_at,checkpoint_id FROM task_execution_stage_attempts WHERE id=$1 AND execution_run_id=$2 AND user_id=$3",
    [claimed.id, runId, userId]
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
  process.stdout.write("Actual PostgreSQL cancellation race: durable attempt completion fenced, attempt and stage cancelled, no checkpoint issued.\\n");
} finally {
  await pool.end();
}
