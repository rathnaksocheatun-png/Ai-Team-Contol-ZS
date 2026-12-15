import { randomUUID } from "node:crypto";

const SHA256 = /^[a-f0-9]{64}$/;
const REQUIRED_POLICY_VERSION = /^[a-zA-Z0-9._-]{1,64}$/;

export class PostgresExecutionAdmissionStore {
  constructor({ pool, now = () => new Date() }) {
    if (!pool || typeof pool.connect !== "function") {
      throw new TypeError("A PostgreSQL pool with connect() is required.");
    }
    if (typeof now !== "function") throw new TypeError("A clock function is required.");
    this.pool = pool;
    this.now = now;
  }

  async admit({
    userId,
    runId,
    challengeHash,
    planDigest,
    assignmentDigest,
    policyVersion,
    acknowledgedNoProviderCalls,
    acknowledgedNoGithubWrites
  }) {
    if (typeof userId !== "string" || !userId.trim() ||
        typeof runId !== "string" || !runId.trim()) {
      throw new TypeError("Owner and execution run identifiers are required.");
    }
    for (const [value, label] of [
      [challengeHash, "challenge hash"],
      [planDigest, "plan digest"],
      [assignmentDigest, "assignment digest"]
    ]) {
      if (typeof value !== "string" || !SHA256.test(value)) {
        throw new TypeError("A valid " + label + " is required.");
      }
    }
    if (typeof policyVersion !== "string" || !REQUIRED_POLICY_VERSION.test(policyVersion)) {
      throw new TypeError("A valid execution policy version is required.");
    }
    if (acknowledgedNoProviderCalls !== true || acknowledgedNoGithubWrites !== true) {
      throw new Error("Both execution safety acknowledgements are required.");
    }

    const client = await this.pool.connect();
    const now = new Date(this.now());
    if (!Number.isFinite(now.getTime())) {
      client.release();
      throw new TypeError("A valid admission clock value is required.");
    }
    const timestamp = now.toISOString();

    try {
      await client.query("BEGIN");

      // Lock the owner-scoped run first. Cancellation and admission therefore
      // serialize on the same row and have a single, durable winner.
      const runResult = await client.query(
        `SELECT id,user_id,plan_sha256,assignments,status,expires_at
         FROM task_execution_runs
         WHERE id=$1 AND user_id=$2
         FOR UPDATE`,
        [runId, userId]
      );
      const run = runResult.rows[0];
      if (!run || run.status !== "awaiting_execution_confirmation" ||
          new Date(run.expires_at).getTime() <= now.getTime() ||
          String(run.plan_sha256).trim() !== planDigest) {
        throw new Error("Run is unavailable, expired, cancelled, or its approved plan changed.");
      }

      const actualAssignmentDigest = await client.query(
        "SELECT encode(digest($1::text,'sha256'),'hex') AS digest",
        [JSON.stringify(run.assignments)]
      );
      if (actualAssignmentDigest.rows[0]?.digest !== assignmentDigest) {
        throw new Error("Execution assignments changed after confirmation was issued.");
      }

      // Lock the exact one-time challenge after locking the run. All admission
      // writers use this lock order to avoid deadlocks.
      const challengeResult = await client.query(
        `SELECT token_sha256 FROM execution_confirmation_challenges
         WHERE token_sha256=$1 AND user_id=$2 AND run_id=$3
           AND plan_sha256=$4 AND assignment_sha256=$5 AND expires_at>$6
         FOR UPDATE`,
        [challengeHash, userId, runId, planDigest, assignmentDigest, timestamp]
      );
      if (!challengeResult.rows[0]) {
        throw new Error("Confirmation challenge is invalid, expired, already used, or does not match this run.");
      }

      // Build access is checked and row-locked in this same transaction.
      const entitlement = await client.query(
        `SELECT user_id,feature_key,expires_at
         FROM user_feature_entitlements
         WHERE user_id=$1 AND feature_key='build' AND status='active'
           AND starts_at<=$2 AND expires_at>$2
         FOR UPDATE`,
        [userId, timestamp]
      );
      if (!entitlement.rows[0]) {
        throw new Error("An active Build entitlement is required for execution admission.");
      }

      const authorizationId = randomUUID();
      const outboxId = randomUUID();

      const consumed = await client.query(
        `DELETE FROM execution_confirmation_challenges
         WHERE token_sha256=$1 AND user_id=$2 AND run_id=$3
         RETURNING token_sha256`,
        [challengeHash, userId, runId]
      );
      if (consumed.rowCount !== 1) {
        throw new Error("Confirmation challenge was already consumed.");
      }

      await client.query(
        `INSERT INTO task_execution_authorizations
          (id,execution_run_id,user_id,plan_sha256,assignment_sha256,challenge_sha256,
           policy_version,acknowledged_no_provider_calls,acknowledged_no_github_writes,
           entitlement_checked_at,created_at,expires_at,status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,true,true,$8,$8,$9,'admitted')`,
        [authorizationId,runId,userId,planDigest,assignmentDigest,challengeHash,
         policyVersion,timestamp,run.expires_at]
      );

      const queued = await client.query(
        `UPDATE task_execution_runs
         SET status='queued',updated_at=$3,next_attempt_at=$3
         WHERE id=$1 AND user_id=$2 AND status='awaiting_execution_confirmation'
           AND expires_at>$3
         RETURNING id,status,attempt_count,next_attempt_at,expires_at`,
        [runId,userId,timestamp]
      );
      if (queued.rowCount !== 1) {
        throw new Error("Run could not be admitted to the execution queue.");
      }

      await client.query(
        `INSERT INTO task_execution_admission_outbox
          (id,execution_run_id,user_id,authorization_id,event_type,created_at)
         VALUES ($1,$2,$3,$4,'execution.admitted',$5)`,
        [outboxId,runId,userId,authorizationId,timestamp]
      );

      await client.query("COMMIT");
      return Object.freeze({
        run: Object.freeze({ ...queued.rows[0] }),
        authorizationId,
        outboxId,
        admittedAt: timestamp
      });
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch {}
      throw error;
    } finally {
      client.release();
    }
  }
}
