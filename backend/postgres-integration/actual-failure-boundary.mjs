import assert from "node:assert/strict";
import pg from "pg";
import { AIProviderAdapter } from "../ai-provider-adapters.mjs";
import { createProviderFailureEvidence } from "../provider-failure-evidence.mjs";
import { PostgresExecutionStageStore } from "../postgres-execution-stage-store.mjs";
import { PostgresProviderFailoverStore } from "../postgres-provider-failover-store.mjs";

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
const userId = "10000000-0000-4000-8000-000000000001";
const executionRunId = "70000000-0000-4000-8000-000000000003";
const failedStageId = "provider-failure-attempt";
const sourceProfileId = "60000000-0000-4000-8000-000000000001";
const backupProfileId = "60000000-0000-4000-8000-000000000002";
const leaseToken = "90000000-0000-4000-8000-000000000005";

try {
  const adapter = new AIProviderAdapter({
    providerId: "openai",
    fetchImpl: async () => ({
      ok: false,
      status: 429,
      headers: { get() { return null; } },
      async json() { return { error: { type: "rate_limit_error" } }; }
    })
  });
  let providerError;
  try {
    await adapter.generate(
      { providerId: "openai", model: "ci-model-a" },
      { prompt: "synthetic CI request", maxOutputTokens: 16 },
      "synthetic-ci-credential"
    );
  } catch (error) {
    providerError = error;
  }
  assert.ok(providerError, "synthetic adapter must return a rate-limit error");

  const evidence = createProviderFailureEvidence(providerError, {
    userId,
    profileId: sourceProfileId,
    providerId: "openai",
    role: "planner",
    billingMode: "free_tier"
  });
  assert.ok(evidence, "only genuine adapter-origin evidence is accepted");

  const stages = new PostgresExecutionStageStore({ pool });
  const failover = new PostgresProviderFailoverStore({ pool });
  const recorded = await stages.failStageWithProviderEvidence({
    executionRunId,
    userId,
    stageId: failedStageId,
    workerId: "ci-provider-failure-worker",
    leaseToken,
    failoverIntent: {
      evidence,
      nextProfileId: backupProfileId,
      reason: "rate_limited",
      correlationId: "ci-failure-boundary-0001",
      expectedAssignmentVersion: 1
    }
  });

  assert.equal(recorded.failedStageId, failedStageId);
  assert.equal(recorded.checkpoint.stageId, "prior-safe-checkpoint");
  assert.equal(recorded.outboxEvent.status, "pending");

  const before = await pool.query(
    "SELECT status,checkpoint_id,result_ref,output_digest FROM task_execution_stages WHERE execution_run_id=$1 AND user_id=$2 AND stage_id=$3",
    [executionRunId, userId, failedStageId]
  );
  assert.equal(before.rows[0].status, "failed");
  assert.equal(before.rows[0].checkpoint_id, null);
  assert.equal(before.rows[0].result_ref, null);
  assert.equal(before.rows[0].output_digest, null);

  const attemptState = await pool.query(
    "SELECT status,failure_category,failure_evidence_id,checkpoint_id FROM task_execution_stage_attempts WHERE execution_run_id=$1 AND user_id=$2 AND stage_id=$3",
    [executionRunId, userId, failedStageId]
  );
  assert.equal(attemptState.rows[0].status, "failed");
  assert.equal(attemptState.rows[0].failure_category, "rate_limited");
  assert.ok(attemptState.rows[0].failure_evidence_id);
  assert.equal(attemptState.rows[0].checkpoint_id, null);

  const outbox = await pool.query(
    "SELECT stage_id,failed_stage_id,failed_attempt_id,status FROM task_provider_failover_outbox WHERE id=$1",
    [recorded.outboxEvent.id]
  );
  assert.equal(outbox.rows[0].stage_id, "prior-safe-checkpoint");
  assert.equal(outbox.rows[0].failed_stage_id, failedStageId);
  assert.ok(outbox.rows[0].failed_attempt_id);
  assert.equal(outbox.rows[0].status, "pending");

  const consumed = await failover.processOutboxEvent({ eventId: recorded.outboxEvent.id });
  assert.equal(consumed.status, "processed");
  assert.equal(consumed.assignment.version, 2);
  assert.equal(consumed.assignment.activeProfileId, backupProfileId);

  const audit = await pool.query(
    "SELECT count(*)::int AS count FROM provider_failover_events WHERE execution_run_id=$1 AND user_id=$2 AND correlation_id=$3",
    [executionRunId, userId, "ci-failure-boundary-0001"]
  );
  assert.equal(audit.rows[0].count, 1);

  const retry = await stages.claimStageAttempt({
    executionRunId,
    userId,
    stageId: failedStageId,
    workerId: "ci-provider-retry-worker",
    idempotencyKey: "ci-provider-retry-attempt-0008"
  });
  assert.equal(retry.attemptNumber, 2);
  assert.equal(retry.attemptKind, "provider_failover");
  assert.equal(retry.retryOfAttemptId, outbox.rows[0].failed_attempt_id);
  assert.equal(retry.providerProfileId, backupProfileId);
  assert.equal(retry.billingMode, "free_tier");

  const completedRetry = await stages.completeStageAttempt({
    executionRunId,
    userId,
    stageId: failedStageId,
    attemptId: retry.id,
    workerId: "ci-provider-retry-worker",
    leaseToken: retry.leaseToken,
    resultRef: "ci://retry-result/provider-failure-attempt",
    outputDigest: "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"
  });
  assert.equal(completedRetry.attempt.status, "succeeded");
  assert.equal(completedRetry.stage.status, "completed");
  assert.equal(completedRetry.checkpoint.stageId, failedStageId);

  const attempts = await pool.query(
    "SELECT attempt_number,status,attempt_kind,provider_profile_id FROM task_execution_stage_attempts WHERE execution_run_id=$1 AND user_id=$2 AND stage_id=$3 ORDER BY attempt_number",
    [executionRunId, userId, failedStageId]
  );
  assert.deepEqual(attempts.rows.map(x => [x.attempt_number,x.status,x.attempt_kind,x.provider_profile_id]), [
    [1,"failed","initial",sourceProfileId],
    [2,"succeeded","provider_failover",backupProfileId]
  ]);

  process.stdout.write("Actual PostgreSQL provider failure and retry lifecycle: failed attempt retained, safe checkpoint reused, substitute provider retried once, and logical stage completed.\\n");
} finally {
  await pool.end();
}
