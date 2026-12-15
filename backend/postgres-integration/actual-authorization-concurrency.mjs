import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import pg from "pg";
import { PostgresExecutionConfirmationStore } from "../postgres-execution-confirmation-store.mjs";
import { PostgresExecutionQueueStore } from "../postgres-execution-queue-store.mjs";

const { Pool } = pg;
const pool = new Pool({
  host: process.env.PGHOST,
  port: Number(process.env.PGPORT || 5432),
  user: process.env.PGUSER,
  password: process.env.PGPASSWORD,
  database: process.env.PGDATABASE,
  max: 8,
  connectionTimeoutMillis: 5000,
  idleTimeoutMillis: 5000
});

const ownerId = "10000000-0000-4000-8000-000000000001";
const taskId = "30000000-0000-4000-8000-000000000001";
const githubAccountId = "20000000-0000-4000-8000-000000000001";
const planDigest = "c".repeat(64);
const assignmentDigest = "d".repeat(64);
const confirmationStore = new PostgresExecutionConfirmationStore({ pool });
const queueStore = new PostgresExecutionQueueStore({
  pool,
  async verifyExecutionConfirmation() { return true; }
});

function hash(value) {
  return createHash("sha256").update(value).digest("hex");
}

async function createPendingRun() {
  const runId = randomUUID();
  await pool.query(
    `INSERT INTO task_execution_runs
      (id,task_id,user_id,github_account_id,repository_id,repository_full_name,
       plan_sha256,assignments,status,expires_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,'awaiting_execution_confirmation',now()+interval '10 minutes')`,
    [runId,taskId,ownerId,githubAccountId,"repo-ci-auth","ci-owner-a/auth-test",planDigest,JSON.stringify({planner:"ci-profile"})]
  );
  return runId;
}

async function createChallenge(runId, rawToken) {
  const now = new Date();
  await confirmationStore.create({
    tokenHash: hash(rawToken),
    userId: ownerId,
    runId,
    planDigest,
    assignmentDigest,
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + 5 * 60_000).toISOString()
  });
  return {
    tokenHash: hash(rawToken),
    userId: ownerId,
    runId,
    planDigest,
    assignmentDigest,
    now: new Date().toISOString()
  };
}

try {
  // Two independent PostgreSQL connections race to consume one challenge.
  const replayRunId = await createPendingRun();
  const replayInput = await createChallenge(replayRunId, "ci-one-time-confirmation-token");
  const [consumeA, consumeB] = await Promise.all([
    confirmationStore.consume(replayInput),
    confirmationStore.consume(replayInput)
  ]);
  assert.equal([consumeA, consumeB].filter(Boolean).length, 1,
    "a confirmation challenge must be consumed exactly once");
  const replayState = await pool.query(
    "SELECT count(*)::int AS count FROM execution_confirmation_challenges WHERE token_sha256=$1",
    [replayInput.tokenHash]
  );
  assert.equal(replayState.rows[0].count, 0);

  // Owner mismatch must not consume another owner's challenge.
  const ownerRunId = await createPendingRun();
  const ownerInput = await createChallenge(ownerRunId, "ci-owner-bound-confirmation-token");
  const wrongOwner = await confirmationStore.consume({
    ...ownerInput,
    userId: "10000000-0000-4000-8000-000000000002"
  });
  assert.equal(wrongOwner, null);
  const ownerChallenge = await pool.query(
    "SELECT count(*)::int AS count FROM execution_confirmation_challenges WHERE token_sha256=$1",
    [ownerInput.tokenHash]
  );
  assert.equal(ownerChallenge.rows[0].count, 1);

  // Concurrent queue admissions are serialized by the conditional UPDATE.
  const queueRunId = await createPendingRun();
  const admissions = await Promise.allSettled([
    queueStore.enqueueConfirmed({ userId: ownerId, runId: queueRunId, confirmation: "ci-approved" }),
    queueStore.enqueueConfirmed({ userId: ownerId, runId: queueRunId, confirmation: "ci-approved" })
  ]);
  assert.equal(admissions.filter(x => x.status === "fulfilled").length, 1,
    "exactly one concurrent admission may transition the run to queued");
  const queueState = await pool.query(
    "SELECT status FROM task_execution_runs WHERE id=$1 AND user_id=$2",
    [queueRunId,ownerId]
  );
  assert.equal(queueState.rows[0].status, "queued");

  // Characterize the known non-atomic boundary: challenge consumption commits
  // before queue admission. Cancellation in between strands the consumed token.
  const gapRunId = await createPendingRun();
  const gapInput = await createChallenge(gapRunId, "ci-atomicity-gap-token");
  const consumed = await confirmationStore.consume(gapInput);
  assert.ok(consumed, "the challenge should be consumed before the race is introduced");
  await pool.query(
    "UPDATE task_execution_runs SET status='cancelled',cancelled_at=now(),updated_at=now() WHERE id=$1 AND user_id=$2 AND status='awaiting_execution_confirmation'",
    [gapRunId,ownerId]
  );
  await assert.rejects(
    queueStore.enqueueConfirmed({ userId: ownerId, runId: gapRunId, confirmation: "ci-approved" }),
    /unavailable, expired, or already queued/
  );
  const stranded = await pool.query(
    `SELECT r.status,
       (SELECT count(*)::int FROM execution_confirmation_challenges c WHERE c.run_id=r.id) AS challenge_count
     FROM task_execution_runs r WHERE r.id=$1 AND r.user_id=$2`,
    [gapRunId,ownerId]
  );
  assert.deepEqual([stranded.rows[0].status,stranded.rows[0].challenge_count],["cancelled",0]);
  assert.equal(await confirmationStore.consume(gapInput), null,
    "the consumed challenge cannot be restored after queue admission fails");

  process.stdout.write(
    "Actual PostgreSQL authorization concurrency: one-time consume, owner binding, and duplicate queue admission passed. Known split-transaction cancellation gap reproduced and asserted; atomic admission remains unimplemented.\\n"
  );
} finally {
  await pool.end();
}
