import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import pg from "pg";
import { PostgresExecutionConfirmationStore } from "../postgres-execution-confirmation-store.mjs";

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

  // Queue admission is no longer available through this legacy challenge
  // store. Atomic admission and worker authorization are tested separately in
  // actual-atomic-admission.mjs using the durable authorization transaction.

  process.stdout.write(
    "Actual PostgreSQL confirmation concurrency: one-time consume and owner binding passed. Atomic admission and worker authorization are covered by actual-atomic-admission.mjs.\\n"
  );
} finally {
  await pool.end();
}
