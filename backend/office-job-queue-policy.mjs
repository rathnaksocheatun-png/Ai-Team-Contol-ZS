const ID = /^[A-Za-z0-9_-]{1,128}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256 = /^sha256:[a-f0-9]{64}$/;
const JOB_TYPES = new Set(["office_docx_inspect", "office_pptx_inspect", "office_pdf_inspect"]);
const STATUSES = new Set(["queued", "leased", "running", "retry_wait", "succeeded", "failed", "cancelled"]);
const TERMINAL = new Set(["succeeded", "failed", "cancelled"]);
const MAX_ATTEMPTS = 5;
const MAX_BACKOFF_MS = 60 * 60 * 1000;
const MAX_LEASE_MS = 5 * 60 * 1000;

export class OfficeJobQueuePolicyError extends Error {
  constructor(code) { super(code); this.name = "OfficeJobQueuePolicyError"; this.code = code; }
}
function fail(code) { throw new OfficeJobQueuePolicyError(code); }
function record(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }
function iso(value, code) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) fail(code);
  return date.toISOString();
}

/** Creates a metadata-only enqueue request. No queue, worker, or storage is started. */
export function createOfficeJobRequest(input) {
  if (!record(input) || !UUID.test(input.ownerUserId || "") ||
      !ID.test(input.jobId || "") || !ID.test(input.sourceId || "") ||
      !JOB_TYPES.has(input.jobType) || !ID.test(input.idempotencyKey || "") ||
      !SHA256.test(input.requestDigest || "") ||
      !Number.isSafeInteger(input.maxAttempts ?? MAX_ATTEMPTS) ||
      (input.maxAttempts ?? MAX_ATTEMPTS) < 1 || (input.maxAttempts ?? MAX_ATTEMPTS) > MAX_ATTEMPTS) {
    fail("office_job_request_invalid");
  }
  return Object.freeze({
    jobId: input.jobId,
    ownerUserId: input.ownerUserId,
    sourceId: input.sourceId,
    jobType: input.jobType,
    idempotencyKey: input.idempotencyKey,
    requestDigest: input.requestDigest,
    status: "queued",
    attemptCount: 0,
    leaseGeneration: 0,
    maxAttempts: input.maxAttempts ?? MAX_ATTEMPTS,
    availableAt: iso(input.availableAt ?? Date.now(), "office_job_available_at_invalid"),
    leaseOwner: null,
    leaseExpiresAt: null,
    cancelRequestedAt: null,
    resultDigest: null,
    safeErrorCode: null,
    createdAt: iso(input.createdAt ?? Date.now(), "office_job_created_at_invalid"),
    updatedAt: iso(input.updatedAt ?? Date.now(), "office_job_updated_at_invalid"),
    persistenceStatus: "contract_only_not_enqueued"
  });
}

/** Idempotency key reuse is allowed only for the same owner and exact request digest. */
export function compareOfficeJobIdempotency(existing, proposed) {
  if (!record(existing) || !record(proposed) ||
      existing.ownerUserId !== proposed.ownerUserId ||
      existing.idempotencyKey !== proposed.idempotencyKey) fail("office_job_idempotency_scope_mismatch");
  if (existing.requestDigest !== proposed.requestDigest || existing.jobType !== proposed.jobType ||
      existing.sourceId !== proposed.sourceId) fail("office_job_idempotency_conflict");
  return Object.freeze({ disposition: "reuse_existing_job", jobId: existing.jobId });
}

/** Pure state transition contract. Durable CAS, authorization and queue transactions are external requirements. */
export function transitionOfficeJob(job, action, input = {}) {
  if (!record(job) || !STATUSES.has(job.status)) fail("office_job_state_invalid");
  const now = iso(input.now ?? Date.now(), "office_job_time_invalid");
  const next = { ...job, updatedAt: now, persistenceStatus: "transition_proposed_not_persisted" };
  switch (action) {
    case "claim": {
      if (!["queued", "retry_wait"].includes(job.status) || new Date(job.availableAt).getTime() > Date.parse(now)) fail("office_job_not_claimable");
      if (!ID.test(input.workerId || "") || !Number.isSafeInteger(input.leaseMilliseconds) ||
          input.leaseMilliseconds < 1000 || input.leaseMilliseconds > MAX_LEASE_MS ||
          job.attemptCount >= job.maxAttempts) fail("office_job_claim_invalid");
      next.status = "leased";
      next.leaseOwner = input.workerId;
      next.leaseExpiresAt = new Date(Date.parse(now) + input.leaseMilliseconds).toISOString();
      next.attemptCount = job.attemptCount + 1;
      next.leaseGeneration = (job.leaseGeneration ?? 0) + 1;
      next.safeErrorCode = null;
      break;
    }
    case "start":
      if (job.status !== "leased" || job.leaseOwner !== input.workerId || input.leaseGeneration !== job.leaseGeneration || input.leaseGeneration !== job.leaseGeneration ||
          !job.leaseExpiresAt || Date.parse(job.leaseExpiresAt) <= Date.parse(now)) fail("office_job_lease_invalid");
      if (job.cancelRequestedAt) { next.status = "cancelled"; next.leaseOwner = null; next.leaseExpiresAt = null; break; }
      next.status = "running";
      break;
    case "heartbeat":
      if (!["leased", "running"].includes(job.status) || job.leaseOwner !== input.workerId || input.leaseGeneration !== job.leaseGeneration ||
          !job.leaseExpiresAt || Date.parse(job.leaseExpiresAt) <= Date.parse(now) ||
          !Number.isSafeInteger(input.leaseMilliseconds) || input.leaseMilliseconds < 1000 ||
          input.leaseMilliseconds > MAX_LEASE_MS) fail("office_job_lease_invalid");
      next.leaseExpiresAt = new Date(Date.parse(now) + input.leaseMilliseconds).toISOString();
      break;
    case "request_cancel":
      if (TERMINAL.has(job.status)) fail("office_job_terminal");
      if (!["owner", "admin"].includes(input.actorRole) ||
          (input.actorRole === "owner" && input.actorUserId !== job.ownerUserId)) fail("office_job_cancel_forbidden");
      next.cancelRequestedAt = now;
      if (job.status === "queued" || job.status === "retry_wait") {
        next.status = "cancelled";
        next.leaseOwner = null;
        next.leaseExpiresAt = null;
      }
      break;
    case "complete":
      if (job.status !== "running" || job.leaseOwner !== input.workerId || input.leaseGeneration !== job.leaseGeneration ||
          !job.leaseExpiresAt || Date.parse(job.leaseExpiresAt) <= Date.parse(now)) fail("office_job_lease_invalid");
      if (job.cancelRequestedAt) { next.status = "cancelled"; next.resultDigest = null; }
      else {
        if (!SHA256.test(input.resultDigest || "")) fail("office_job_result_digest_invalid");
        next.status = "succeeded";
        next.resultDigest = input.resultDigest;
      }
      next.leaseOwner = null;
      next.leaseExpiresAt = null;
      break;
    case "fail": {
      if (!["leased", "running"].includes(job.status) || job.leaseOwner !== input.workerId || input.leaseGeneration !== job.leaseGeneration ||
          !job.leaseExpiresAt || Date.parse(job.leaseExpiresAt) <= Date.parse(now) ||
          !ID.test(input.safeErrorCode || "")) fail("office_job_failure_invalid");
      next.leaseOwner = null;
      next.leaseExpiresAt = null;
      next.safeErrorCode = input.safeErrorCode;
      if (job.cancelRequestedAt) next.status = "cancelled";
      else if (input.retryable === true && job.attemptCount < job.maxAttempts) {
        const delay = Math.min(MAX_BACKOFF_MS, Math.max(1000, Number(input.retryDelayMs) || 1000));
        next.status = "retry_wait";
        next.availableAt = new Date(Date.parse(now) + delay).toISOString();
      } else next.status = "failed";
      break;
    }
    case "expire_lease":
      if (!["leased", "running"].includes(job.status) || !job.leaseExpiresAt ||
          Date.parse(job.leaseExpiresAt) > Date.parse(now)) fail("office_job_lease_not_expired");
      next.leaseOwner = null;
      next.leaseExpiresAt = null;
      if (job.cancelRequestedAt) next.status = "cancelled";
      else if (job.attemptCount < job.maxAttempts) {
        next.status = "retry_wait";
        next.availableAt = new Date(Date.parse(now) + Math.min(MAX_BACKOFF_MS, 5000 * job.attemptCount)).toISOString();
        next.safeErrorCode = "worker_lease_expired";
      } else {
        next.status = "failed";
        next.safeErrorCode = "worker_lease_expired";
      }
      break;
    default:
      fail("office_job_action_invalid");
  }
  return Object.freeze(next);
}

export const OFFICE_JOB_QUEUE_LIMITS = Object.freeze({
  maxAttempts: MAX_ATTEMPTS,
  maxLeaseMilliseconds: MAX_LEASE_MS,
  maxBackoffMilliseconds: MAX_BACKOFF_MS,
  workerEnabled: false,
  queuePersistence: "migration_schema_only_not_applied",
  claimStrategyRequired: "transactional_select_for_update_skip_locked",
  stateUpdateRequired: "compare_and_swap_with_audit_event"
});
