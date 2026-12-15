import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import pg from "pg";
import { PostgresExecutionAdmissionStore } from "../postgres-execution-admission-store.mjs";
import { PostgresExecutionQueueStore } from "../postgres-execution-queue-store.mjs";
import { PostgresExecutionConfirmationStore } from "../postgres-execution-confirmation-store.mjs";
import { createExecutionConfirmationApi } from "../execution-confirmation-api.mjs";
import { createBackendServer } from "../server.mjs";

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
const planDigest = "e".repeat(64);
const assignments = { planner: "ci-profile", reviewer: "ci-reviewer" };
const assignmentDigest = createHash("sha256").update(JSON.stringify(assignments)).digest("hex");
const confirmationStore = new PostgresExecutionConfirmationStore({ pool });
const admissionStore = new PostgresExecutionAdmissionStore({ pool });
const api = createExecutionConfirmationApi({
  runStore: { async getForUser(userId, runId) {
    const result = await pool.query("SELECT id,user_id,plan_sha256,assignments,status,expires_at FROM task_execution_runs WHERE id=$1 AND user_id=$2",[runId,userId]);
    const row = result.rows[0];
    return row ? { id:row.id,userId:row.user_id,planDigest:String(row.plan_sha256).trim(),assignments:row.assignments,status:row.status,expiresAt:row.expires_at } : null;
  }},
  confirmationService: { async issue() { throw new Error("Challenge issue is not part of this confirm-only test."); } },
  admissionStore,
  featureAccess: async ({userId,featureKey}) => userId===ownerId && featureKey==="build",
  now: () => Date.now()
});

const digest = value => createHash("sha256").update(value).digest("hex");

async function seedBuildEntitlement() {
  const checkoutId = randomUUID();
  await pool.query(
    `INSERT INTO subscription_checkout_intents
      (id,user_id,provider,plan_id,amount_minor,currency,status,created_at,expires_at,paid_at)
     VALUES ($1,$2,'ci_fixture','monthly_1m',99,'USD','paid',now()-interval '1 minute',now()+interval '1 day',now())`,
    [checkoutId,ownerId]
  );
  await pool.query(
    `INSERT INTO user_feature_entitlements
      (user_id,feature_key,status,starts_at,expires_at,source_checkout_intent_id)
     VALUES ($1,'build','active',now()-interval '1 minute',now()+interval '1 day',$2)
     ON CONFLICT (user_id,feature_key) DO UPDATE SET status='active',
       starts_at=EXCLUDED.starts_at,expires_at=EXCLUDED.expires_at,
       source_checkout_intent_id=EXCLUDED.source_checkout_intent_id,updated_at=now()`,
    [ownerId,checkoutId]
  );
}

async function createPendingRun() {
  const runId = randomUUID();
  await pool.query(
    `INSERT INTO task_execution_runs
      (id,task_id,user_id,github_account_id,repository_id,repository_full_name,
       plan_sha256,assignments,status,expires_at)
     VALUES ($1,$2,$3,$4,'repo-ci-atomic','ci-owner-a/atomic-admission',
       $5,$6::jsonb,'awaiting_execution_confirmation',now()+interval '10 minutes')`,
    [runId,taskId,ownerId,githubAccountId,planDigest,JSON.stringify(assignments)]
  );
  return runId;
}

async function createQueuedRunWithAuthorization({authorizationPlan=planDigest,authorizationAssignment=assignmentDigest,authorizationStatus="admitted",expired=false}={}) {
  const runId = await createPendingRun();
  await pool.query(
    "UPDATE task_execution_runs SET status='queued' WHERE id=$1 AND user_id=$2",
    [runId, ownerId]
  );
  const authId = randomUUID();
  await pool.query(
    `INSERT INTO task_execution_authorizations
      (id,execution_run_id,user_id,plan_sha256,assignment_sha256,challenge_sha256,
       policy_version,acknowledged_no_provider_calls,acknowledged_no_github_writes,
       entitlement_checked_at,created_at,expires_at,status)
     VALUES ($1,$2,$3,$4,$5,$6,'phase171.ci',true,true,
       CASE WHEN $8 THEN now()-interval '2 minutes' ELSE now() END,
       CASE WHEN $8 THEN now()-interval '2 minutes' ELSE now() END,
       CASE WHEN $8 THEN now()-interval '1 minute' ELSE now()+interval '5 minutes' END,$7)`,
    [authId,runId,ownerId,authorizationPlan,authorizationAssignment,"f".repeat(64),authorizationStatus,expired]
  );
  return runId;
}

async function revokeAuthorizationWithRunFirstLock(runId) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const run = await client.query(
      "SELECT id,user_id FROM task_execution_runs WHERE id=$1 AND user_id=$2 FOR UPDATE",
      [runId, ownerId]
    );
    assert.equal(run.rowCount,1);
    const authorization = await client.query(
      "SELECT id FROM task_execution_authorizations WHERE execution_run_id=$1 AND user_id=$2 FOR UPDATE",
      [runId, ownerId]
    );
    assert.equal(authorization.rowCount,1);
    await client.query(
      "UPDATE task_execution_authorizations SET status='revoked' WHERE id=$1",
      [authorization.rows[0].id]
    );
    await client.query("COMMIT");
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    throw error;
  } finally {
    client.release();
  }
}

async function issueChallenge(runId, token) {
  const createdAt = new Date();
  await confirmationStore.create({
    tokenHash: digest(token), userId: ownerId, runId, planDigest,
    assignmentDigest, createdAt: createdAt.toISOString(),
    expiresAt: new Date(createdAt.getTime()+5*60_000).toISOString()
  });
  return {
    userId: ownerId, runId, challengeHash: digest(token), planDigest,
    assignmentDigest, policyVersion: "phase169.v1",
    acknowledgedNoProviderCalls: true,
    acknowledgedNoGithubWrites: true
  };
}

try {
  await seedBuildEntitlement();

  // Two real concurrent PostgreSQL sessions race for one run/challenge.
  // Row locking means one complete transaction wins; the other observes queued.
  const runId = await createPendingRun();
  const input = await issueChallenge(runId,"ci-atomic-admission-concurrent-token");
  const rawToken = "ci-atomic-admission-concurrent-token";
  const httpServer = createBackendServer({
    executionApi: api,
    allowedOrigin: "http://app.test",
    isSecureRequest: () => true,
    authenticate: async request => { request.auth = { userId: ownerId }; },
    verifyCsrfToken: async ({ request }) => request.headers["x-csrf-token"] === "ci-valid-csrf"
  });
  await new Promise(resolve => httpServer.listen(0,"127.0.0.1",resolve));
  const httpBase = "http://127.0.0.1:" + httpServer.address().port;
  const confirmBody = JSON.stringify({
    challenge: rawToken, planDigest,
    acknowledgedNoProviderCalls: true, acknowledgedNoGithubWrites: true
  });
  try {
    const wrongOrigin = await fetch(httpBase + "/api/execution-runs/" + runId + "/confirm", {
      method: "POST", headers: { origin: "http://evil.test", "content-type": "application/json", "x-csrf-token": "ci-valid-csrf" },
      body: confirmBody
    });
    assert.equal(wrongOrigin.status,403);
    const wrongCsrf = await fetch(httpBase + "/api/execution-runs/" + runId + "/confirm", {
      method: "POST", headers: { origin: "http://app.test", "content-type": "application/json" },
      body: confirmBody
    });
    assert.equal(wrongCsrf.status,403);
    const attempts = await Promise.all([1,2].map(() => fetch(httpBase + "/api/execution-runs/" + runId + "/confirm", {
      method: "POST",
      headers: { origin: "http://app.test", "content-type": "application/json", "x-csrf-token": "ci-valid-csrf" },
      body: confirmBody
    })));
    assert.deepEqual(attempts.map(response => response.status).sort(),[202,409]);
    const accepted = attempts.find(response => response.status === 202);
    const acceptedBody = await accepted.json();
    assert.equal(acceptedBody.executionStarted,false);
    assert.equal(acceptedBody.executionPolicy.providerCallsEnabled,false);
    assert.equal(acceptedBody.executionPolicy.githubWritesEnabled,false);
  } finally {
    await new Promise((resolve,reject) => httpServer.close(error => error ? reject(error) : resolve()));
  }

  const state = await pool.query(
    `SELECT r.status,
       (SELECT count(*)::int FROM task_execution_authorizations a WHERE a.execution_run_id=r.id) AS auth_count,
       (SELECT count(*)::int FROM task_execution_admission_outbox o WHERE o.execution_run_id=r.id) AS outbox_count,
       (SELECT count(*)::int FROM execution_confirmation_challenges c WHERE c.run_id=r.id) AS challenge_count
     FROM task_execution_runs r WHERE r.id=$1 AND r.user_id=$2`,
    [runId,ownerId]
  );
  assert.deepEqual(
    [state.rows[0].status,state.rows[0].auth_count,state.rows[0].outbox_count,state.rows[0].challenge_count],
    ["queued",1,1,0]
  );

  // Real PostgreSQL worker authorization: valid admission may be claimed.
  const queueStore = new PostgresExecutionQueueStore({ pool });
  const claimed = await queueStore.claimNext({ workerId: "ci-worker-auth-valid" });
  assert.equal(claimed?.id, runId);
  assert.equal(claimed?.status, "running");
  assert.ok(await queueStore.heartbeat({ runId, workerId: "ci-worker-auth-valid" }));

  // Revocation fences subsequent heartbeats and prevents completion.
  await pool.query(
    `UPDATE task_execution_authorizations SET status='revoked'
     WHERE execution_run_id=$1 AND user_id=$2`,
    [runId, ownerId]
  );
  assert.equal(await queueStore.heartbeat({ runId, workerId: "ci-worker-auth-valid" }), null);
  const revokedState = await pool.query(
    "SELECT status,worker_id FROM task_execution_runs WHERE id=$1 AND user_id=$2",
    [runId, ownerId]
  );
  assert.equal(revokedState.rows[0].status, "cancelled");
  assert.equal(revokedState.rows[0].worker_id, null);
  assert.equal(await queueStore.finish({ runId, workerId: "ci-worker-auth-valid", success: true }), null);

  // A queued legacy row without durable authorization is failed closed.
  const missingAuthorizationRunId = await createPendingRun();
  await pool.query(
    "UPDATE task_execution_runs SET status='queued' WHERE id=$1 AND user_id=$2",
    [missingAuthorizationRunId, ownerId]
  );
  assert.equal(await queueStore.claimNext({ workerId: "ci-worker-missing-auth" }), null);
  const missingAuthorizationState = await pool.query(
    "SELECT status,failure_code FROM task_execution_runs WHERE id=$1 AND user_id=$2",
    [missingAuthorizationRunId, ownerId]
  );
  assert.equal(missingAuthorizationState.rows[0].status, "failed");
  assert.equal(missingAuthorizationState.rows[0].failure_code, "execution_authorization_invalid");

  // Real PostgreSQL digest and expiry mismatches are rejected before a lease.
  for (const invalid of [
    { authorizationPlan: "f".repeat(64) },
    { authorizationAssignment: "a".repeat(64) },
    { expired: true }
  ]) {
    const invalidRunId = await createQueuedRunWithAuthorization(invalid);
    assert.equal(await queueStore.claimNext({ workerId: "ci-worker-invalid-auth" }), null);
    const invalidState = await pool.query(
      "SELECT status,failure_code FROM task_execution_runs WHERE id=$1 AND user_id=$2",
      [invalidRunId, ownerId]
    );
    assert.equal(invalidState.rows[0].status, "failed");
    assert.equal(invalidState.rows[0].failure_code, "execution_authorization_invalid");
  }



  // Claim and authorization revocation race using independent PostgreSQL sessions.
  // Both operations lock run first, then authorization; either winner remains safe.
  const revokeRaceRunId = await createQueuedRunWithAuthorization();
  const [raceClaim] = await Promise.all([
    queueStore.claimNext({ workerId: "ci-worker-revoke-race" }),
    revokeAuthorizationWithRunFirstLock(revokeRaceRunId)
  ]);
  if (raceClaim?.id === revokeRaceRunId) {
    assert.equal(await queueStore.heartbeat({ runId: revokeRaceRunId, workerId: "ci-worker-revoke-race" }), null);
  } else {
    assert.equal(await queueStore.claimNext({ workerId: "ci-worker-revoke-race-retry" }), null);
  }
  const revokeRaceState = await pool.query(
    "SELECT r.status,a.status AS authorization_status FROM task_execution_runs r JOIN task_execution_authorizations a ON a.execution_run_id=r.id AND a.user_id=r.user_id WHERE r.id=$1 AND r.user_id=$2",
    [revokeRaceRunId, ownerId]
  );
  assert.equal(revokeRaceState.rows[0].authorization_status,"revoked");
  assert.ok(["cancelled","failed"].includes(revokeRaceState.rows[0].status));

  // Cancellation that commits first must reject admission without consuming
  // the challenge or creating partial authorization/outbox rows.
  const cancelledRunId = await createPendingRun();
  const cancelledInput = await issueChallenge(cancelledRunId,"ci-atomic-admission-cancel-token");
  await pool.query(
    `UPDATE task_execution_runs
     SET status='cancelled',cancelled_at=now(),updated_at=now()
     WHERE id=$1 AND user_id=$2 AND status='awaiting_execution_confirmation'`,
    [cancelledRunId,ownerId]
  );
  const cancelledResult = await api.confirm({auth:{userId:ownerId},params:{runId:cancelledRunId},body:{challenge:"ci-atomic-admission-cancel-token",planDigest,acknowledgedNoProviderCalls:true,acknowledgedNoGithubWrites:true}});
  assert.equal(cancelledResult.status,409);
  const cancelledState = await pool.query(
    `SELECT r.status,
       (SELECT count(*)::int FROM task_execution_authorizations a WHERE a.execution_run_id=r.id) AS auth_count,
       (SELECT count(*)::int FROM task_execution_admission_outbox o WHERE o.execution_run_id=r.id) AS outbox_count,
       (SELECT count(*)::int FROM execution_confirmation_challenges c WHERE c.run_id=r.id) AS challenge_count
     FROM task_execution_runs r WHERE r.id=$1 AND r.user_id=$2`,
    [cancelledRunId,ownerId]
  );
  assert.deepEqual(
    [cancelledState.rows[0].status,cancelledState.rows[0].auth_count,cancelledState.rows[0].outbox_count,cancelledState.rows[0].challenge_count],
    ["cancelled",0,0,1]
  );

  process.stdout.write("Atomic PostgreSQL admission: concurrent duplicate approval produced one authorization, one queue transition, one outbox event; pre-existing cancellation rejected admission without consuming the challenge.\\n");
} finally {
  await pool.end();
}
