import test from "node:test";
import assert from "node:assert/strict";
import {
  createOfficeQuarantineRecord,
  createOfficeParserJobPolicy,
  transitionOfficeFileLifecycle,
  validateOfficeWorkerCompletionReport
} from "./office-file-processing-policy.mjs";

const hash = "sha256:" + "a".repeat(64);
const outputHash = "sha256:" + "b".repeat(64);
const quarantine = () => createOfficeQuarantineRecord({
  sourceId: "source-1", format: "pptx", byteLength: 1024,
  ownerSubject: "oidc-subject-1", privateObjectRef: "object-1", sha256: hash
});
const job = () => createOfficeParserJobPolicy({ jobId: "job-1", quarantine: quarantine(), requestedPages: 20 });

test("creates private immutable quarantine policy metadata without claiming storage", () => {
  const record = quarantine();
  assert.equal(record.publicAccess, false);
  assert.equal(record.originalImmutable, true);
  assert.equal(record.status, "policy_record_only_not_stored");
  assert.equal(record.malwareStatus, "not_scanned");
});

test("rejects invalid file format, size, object reference and digest", () => {
  const base = { sourceId: "source-1", format: "pptx", byteLength: 1024,
    ownerSubject: "subject", privateObjectRef: "object-1", sha256: hash };
  assert.throws(() => createOfficeQuarantineRecord({ ...base, format: "exe" }), { code: "office_quarantine_record_invalid" });
  assert.throws(() => createOfficeQuarantineRecord({ ...base, byteLength: 99_000_000 }), { code: "office_quarantine_record_invalid" });
  assert.throws(() => createOfficeQuarantineRecord({ ...base, privateObjectRef: "../public" }), { code: "office_quarantine_record_invalid" });
  assert.throws(() => createOfficeQuarantineRecord({ ...base, sha256: "bad" }), { code: "office_quarantine_record_invalid" });
});

test("builds least-privilege parser job policy with no network or credentials", () => {
  const policy = job();
  assert.equal(policy.isolation.network, "disabled");
  assert.equal(policy.isolation.credentials, "none");
  assert.equal(policy.isolation.externalRelationships, "record_only_never_fetch");
  assert.equal(policy.status, "job_policy_only_not_executed");
});

test("rejects parser job without a quarantined file or valid limits", () => {
  const record = quarantine();
  assert.throws(() => createOfficeParserJobPolicy({
    jobId: "job-1", quarantine: { ...record, lifecycleState: "received" }
  }), { code: "office_parser_job_input_invalid" });
  assert.throws(() => createOfficeParserJobPolicy({ jobId: "job-1", quarantine: record, requestedPages: 501 }),
    { code: "office_parser_job_input_invalid" });
});

test("enforces explicit lifecycle transitions and Admin-only approval", () => {
  let record = { lifecycleState: "received", sourceId: "source-1" };
  record = transitionOfficeFileLifecycle(record, "quarantined");
  record = transitionOfficeFileLifecycle(record, "processing");
  record = transitionOfficeFileLifecycle(record, "pending_admin_review");
  assert.throws(() => transitionOfficeFileLifecycle(record, "approved_for_next_stage", { actorRole: "member" }),
    { code: "office_lifecycle_admin_required" });
  record = transitionOfficeFileLifecycle(record, "approved_for_next_stage", { actorRole: "admin" });
  assert.equal(record.lifecycleState, "approved_for_next_stage");
  assert.throws(() => transitionOfficeFileLifecycle(record, "processing"), { code: "office_lifecycle_transition_forbidden" });
});

test("requires deletion request before marking a file deleted", () => {
  const record = { lifecycleState: "failed" };
  assert.throws(() => transitionOfficeFileLifecycle(record, "deleted"), { code: "office_lifecycle_transition_forbidden" });
  const requested = transitionOfficeFileLifecycle(record, "deletion_requested");
  const deleted = transitionOfficeFileLifecycle(requested, "deleted");
  assert.equal(deleted.lifecycleState, "deleted");
});

test("accepts bounded worker report shape but keeps it untrusted", () => {
  const policy = job();
  const result = validateOfficeWorkerCompletionReport({
    jobId: "job-1", sourceId: "source-1", status: "completed",
    inputSha256: hash, outputSha256: outputHash, outputBytes: 4096,
    pageCount: 12, peakMemoryMiB: 256, wallMilliseconds: 1000,
    networkDisabled: true, credentialsAvailable: false,
    hostFilesystemMounted: false, readOnlyInput: true, workerTerminated: true,
    attestationRef: "attestation-1"
  }, policy);
  assert.equal(result.status, "supervisor_report_shape_valid_untrusted");
  assert.equal(result.signatureVerificationRequired, true);
  assert.equal(result.trustedExecutionNotEstablished, true);
});

test("rejects worker report that exceeds resource policy or mismatches input digest", () => {
  const policy = job();
  const report = {
    jobId: "job-1", sourceId: "source-1", status: "completed",
    inputSha256: hash, outputSha256: outputHash, outputBytes: 4096,
    pageCount: 12, peakMemoryMiB: 256, wallMilliseconds: 1000,
    networkDisabled: true, credentialsAvailable: false,
    hostFilesystemMounted: false, readOnlyInput: true, workerTerminated: true,
    attestationRef: "attestation-1"
  };
  assert.throws(() => validateOfficeWorkerCompletionReport({ ...report, peakMemoryMiB: 2048 }, policy),
    { code: "office_worker_completion_report_invalid" });
  assert.throws(() => validateOfficeWorkerCompletionReport({ ...report, inputSha256: outputHash }, policy),
    { code: "office_worker_completion_report_invalid" });
});
