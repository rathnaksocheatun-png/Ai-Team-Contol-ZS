import test from "node:test";
import assert from "node:assert/strict";
import {
  createOfficeJobRequest, compareOfficeJobIdempotency, transitionOfficeJob,
  OFFICE_JOB_QUEUE_LIMITS
} from "./office-job-queue-policy.mjs";

const owner = "123e4567-e89b-42d3-a456-426614174000";
const digest = "sha256:" + "a".repeat(64);
const resultDigest = "sha256:" + "b".repeat(64);
const t0 = "2026-12-15T00:00:00.000Z";
function job(overrides = {}) {
  return createOfficeJobRequest({
    jobId: "job-1", ownerUserId: owner, sourceId: "source-1",
    jobType: "office_pptx_inspect", idempotencyKey: "idem-1",
    requestDigest: digest, createdAt: t0, updatedAt: t0, availableAt: t0, ...overrides
  });
}
function claimed() {
  return transitionOfficeJob(job(), "claim", {
    workerId: "worker-1", leaseMilliseconds: 30_000, now: t0
  });
}
function running() {
  return transitionOfficeJob(claimed(), "start", { workerId: "worker-1", leaseGeneration: 1, now: t0 });
}

test("creates bounded metadata-only Office job request", () => {
  const value = job();
  assert.equal(value.status, "queued");
  assert.equal(value.attemptCount, 0);
  assert.equal(value.persistenceStatus, "contract_only_not_enqueued");
  assert.equal(OFFICE_JOB_QUEUE_LIMITS.workerEnabled, false);
});

test("rejects invalid owners, unsupported job types, unsafe keys and digests", () => {
  assert.throws(() => job({ ownerUserId: "bad" }), { code: "office_job_request_invalid" });
  assert.throws(() => job({ jobType: "shell_exec" }), { code: "office_job_request_invalid" });
  assert.throws(() => job({ idempotencyKey: "../x" }), { code: "office_job_request_invalid" });
  assert.throws(() => job({ requestDigest: "invalid" }), { code: "office_job_request_invalid" });
  assert.throws(() => job({ maxAttempts: 6 }), { code: "office_job_request_invalid" });
});

test("reuses same idempotency request but rejects conflicting key reuse", () => {
  const existing = job();
  assert.equal(compareOfficeJobIdempotency(existing, job()).disposition, "reuse_existing_job");
  assert.throws(() => compareOfficeJobIdempotency(existing, job({ requestDigest: resultDigest })),
    { code: "office_job_idempotency_conflict" });
  assert.throws(() => compareOfficeJobIdempotency(existing, job({ sourceId: "source-2" })),
    { code: "office_job_idempotency_conflict" });
});

test("claims only due jobs and increments attempt count with bounded lease", () => {
  const value = claimed();
  assert.equal(value.status, "leased");
  assert.equal(value.attemptCount, 1);
  assert.equal(value.leaseGeneration, 1);
  assert.equal(value.leaseOwner, "worker-1");
  assert.throws(() => transitionOfficeJob(job(), "claim", {
    workerId: "worker-1", leaseMilliseconds: 30_000, now: "2026-12-15T00:00:01.000Z"
  }), { code: "office_job_not_claimable" });
});

test("requires the active lease owner to start and heartbeat", () => {
  const lease = claimed();
  assert.throws(() => transitionOfficeJob(lease, "start", { workerId: "other", now: t0 }),
    { code: "office_job_lease_invalid" });
  assert.equal(running().status, "running");
  assert.throws(() => transitionOfficeJob(lease, "heartbeat", {
    workerId: "worker-1", leaseGeneration: 1, leaseMilliseconds: 900_000, now: t0
  }), { code: "office_job_lease_invalid" });
});

test("supports owner-scoped cancellation and prevents completion after cancellation", () => {
  assert.throws(() => transitionOfficeJob(job(), "request_cancel", {
    actorRole: "owner", actorUserId: "223e4567-e89b-42d3-a456-426614174000", now: t0
  }), { code: "office_job_cancel_forbidden" });
  const requested = transitionOfficeJob(running(), "request_cancel", {
    actorRole: "owner", actorUserId: owner, now: t0
  });
  const cancelled = transitionOfficeJob(requested, "complete", {
    workerId: "worker-1", leaseGeneration: 1, resultDigest, now: t0
  });
  assert.equal(cancelled.status, "cancelled");
  assert.equal(cancelled.resultDigest, null);
});

test("retries retryable failures with bounded delay and stops after attempt budget", () => {
  const failed = transitionOfficeJob(running(), "fail", {
    workerId: "worker-1", leaseGeneration: 1, retryable: true, retryDelayMs: 5000,
    safeErrorCode: "parser_timeout", now: t0
  });
  assert.equal(failed.status, "retry_wait");
  assert.equal(failed.availableAt, "2026-12-15T00:00:05.000Z");
  let current = job({ maxAttempts: 1 });
  current = transitionOfficeJob(current, "claim", { workerId: "worker-1", leaseMilliseconds: 30_000, now: t0 });
  current = transitionOfficeJob(current, "start", { workerId: "worker-1", leaseGeneration: 1, now: t0 });
  current = transitionOfficeJob(current, "fail", {
    workerId: "worker-1", leaseGeneration: 1, retryable: true, safeErrorCode: "parser_error", now: t0
  });
  assert.equal(current.status, "failed");
});

test("reclaims expired leases through bounded retry or terminal failure", () => {
  const lease = claimed();
  const retried = transitionOfficeJob(lease, "expire_lease", { now: "2026-12-15T00:01:00.000Z" });
  assert.equal(retried.status, "retry_wait");
  const finalJob = job({ maxAttempts: 1 });
  const finalLease = transitionOfficeJob(finalJob, "claim", {
    workerId: "worker-1", leaseMilliseconds: 1000, now: t0
  });
  const terminal = transitionOfficeJob(finalLease, "expire_lease", {
    now: "2026-12-15T00:00:02.000Z"
  });
  assert.equal(terminal.status, "failed");
});


test("rejects stale lease generations even when a worker identifier is reused", () => {
  const lease = claimed();
  const reclaimed = { ...lease, leaseGeneration: lease.leaseGeneration + 1 };
  assert.throws(() => transitionOfficeJob(reclaimed, "start", {
    workerId: "worker-1", leaseGeneration: lease.leaseGeneration, now: t0
  }), { code: "office_job_lease_invalid" });
});

test("completes only with a valid result digest and active lease", () => {
  assert.throws(() => transitionOfficeJob(running(), "complete", {
    workerId: "worker-1", leaseGeneration: 1, resultDigest: "bad", now: t0
  }), { code: "office_job_result_digest_invalid" });
  const completed = transitionOfficeJob(running(), "complete", {
    workerId: "worker-1", leaseGeneration: 1, resultDigest, now: t0
  });
  assert.equal(completed.status, "succeeded");
  assert.equal(completed.leaseOwner, null);
});
