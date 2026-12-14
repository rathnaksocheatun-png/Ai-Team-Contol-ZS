const ID = /^[A-Za-z0-9_-]{1,128}$/;
const SHA256 = /^sha256:[a-f0-9]{64}$/;
const MAX_FILE_BYTES = 50 * 1024 * 1024;
const MAX_PAGES = 500;
const MAX_WALL_MS = 180_000;
const MAX_MEMORY_MIB = 1024;
const MAX_OUTPUT_BYTES = 100 * 1024 * 1024;
const FORMATS = new Set(["docx", "pptx", "pdf"]);
const STATES = new Set([
  "received", "quarantined", "processing", "pending_admin_review",
  "approved_for_next_stage", "failed", "deletion_requested", "deleted"
]);
const TRANSITIONS = Object.freeze({
  received: new Set(["quarantined", "failed", "deletion_requested"]),
  quarantined: new Set(["processing", "failed", "deletion_requested"]),
  processing: new Set(["pending_admin_review", "failed", "deletion_requested"]),
  pending_admin_review: new Set(["approved_for_next_stage", "failed", "deletion_requested"]),
  approved_for_next_stage: new Set(["deletion_requested"]),
  failed: new Set(["deletion_requested"]),
  deletion_requested: new Set(["deleted"]),
  deleted: new Set()
});

export class OfficeFilePolicyError extends Error {
  constructor(code) { super(code); this.name = "OfficeFilePolicyError"; this.code = code; }
}
function fail(code) { throw new OfficeFilePolicyError(code); }
function isRecord(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }

/** Policy metadata only; does not store bytes, create a bucket, or enforce access control. */
export function createOfficeQuarantineRecord(input) {
  if (!isRecord(input) || typeof input.sourceId !== "string" || !ID.test(input.sourceId) ||
      !FORMATS.has(input.format) || !Number.isSafeInteger(input.byteLength) ||
      input.byteLength < 16 || input.byteLength > MAX_FILE_BYTES ||
      typeof input.ownerSubject !== "string" || input.ownerSubject.length < 1 ||
      input.ownerSubject.length > 255 || typeof input.privateObjectRef !== "string" ||
      !ID.test(input.privateObjectRef) || typeof input.sha256 !== "string" ||
      !SHA256.test(input.sha256)) fail("office_quarantine_record_invalid");
  return Object.freeze({
    sourceId: input.sourceId,
    format: input.format,
    byteLength: input.byteLength,
    ownerSubject: input.ownerSubject,
    privateObjectRef: input.privateObjectRef,
    sha256: input.sha256,
    visibility: "owner_and_authorized_admin_only",
    publicAccess: false,
    originalImmutable: true,
    malwareStatus: "not_scanned",
    parserStatus: "not_started",
    lifecycleState: "quarantined",
    status: "policy_record_only_not_stored"
  });
}

/** Builds a least-privilege worker request; it does not launch or authenticate a worker. */
export function createOfficeParserJobPolicy({ jobId, quarantine, requestedPages = MAX_PAGES } = {}) {
  if (typeof jobId !== "string" || !ID.test(jobId) || !isRecord(quarantine) ||
      quarantine.lifecycleState !== "quarantined" ||
      quarantine.status !== "policy_record_only_not_stored" ||
      !FORMATS.has(quarantine.format) || !ID.test(quarantine.sourceId || "") ||
      !ID.test(quarantine.privateObjectRef || "") || !SHA256.test(quarantine.sha256 || "") ||
      !Number.isSafeInteger(quarantine.byteLength) || quarantine.byteLength > MAX_FILE_BYTES ||
      !Number.isSafeInteger(requestedPages) || requestedPages < 1 || requestedPages > MAX_PAGES) {
    fail("office_parser_job_input_invalid");
  }
  return Object.freeze({
    jobId,
    sourceId: quarantine.sourceId,
    format: quarantine.format,
    input: Object.freeze({
      privateObjectRef: quarantine.privateObjectRef,
      expectedSha256: quarantine.sha256,
      maxBytes: quarantine.byteLength
    }),
    isolation: Object.freeze({
      network: "disabled",
      credentials: "none",
      hostFilesystem: "not_mounted",
      filesystem: "read_only_input_ephemeral_output_only",
      uid: "unprivileged",
      childProcesses: 0,
      externalRelationships: "record_only_never_fetch",
      macrosAndEmbeddedExecutables: "reject"
    }),
    limits: Object.freeze({
      pages: requestedPages,
      memoryMiB: MAX_MEMORY_MIB,
      wallMilliseconds: MAX_WALL_MS,
      outputBytes: MAX_OUTPUT_BYTES
    }),
    requiredEvidence: Object.freeze([
      "input_digest_rechecked",
      "network_namespace_disabled",
      "read_only_input_mount",
      "ephemeral_output_quota_enforced",
      "memory_limit_enforced",
      "wall_timeout_enforced",
      "worker_terminated"
    ]),
    status: "job_policy_only_not_executed"
  });
}

/**
 * Validates lifecycle transitions. The caller must separately enforce authorization,
 * durable compare-and-swap, storage deletion, and audit logging.
 */
export function transitionOfficeFileLifecycle(record, nextState, { actorRole = "system" } = {}) {
  if (!isRecord(record) || !STATES.has(record.lifecycleState) || !STATES.has(nextState)) {
    fail("office_lifecycle_state_invalid");
  }
  if (!TRANSITIONS[record.lifecycleState].has(nextState)) {
    fail("office_lifecycle_transition_forbidden");
  }
  if (nextState === "approved_for_next_stage" && actorRole !== "admin") {
    fail("office_lifecycle_admin_required");
  }
  if (nextState === "deleted" && record.lifecycleState !== "deletion_requested") {
    fail("office_lifecycle_delete_not_requested");
  }
  return Object.freeze({
    ...record,
    lifecycleState: nextState,
    status: "lifecycle_transition_proposed_not_persisted"
  });
}

/** Checks a supervisor report's shape and resource bounds; does not verify its signature or trust. */
export function validateOfficeWorkerCompletionReport(report, jobPolicy) {
  if (!isRecord(report) || !isRecord(jobPolicy) ||
      jobPolicy.status !== "job_policy_only_not_executed" ||
      report.jobId !== jobPolicy.jobId || report.sourceId !== jobPolicy.sourceId ||
      report.status !== "completed" ||
      report.inputSha256 !== jobPolicy.input.expectedSha256 ||
      report.networkDisabled !== true || report.credentialsAvailable !== false ||
      report.hostFilesystemMounted !== false || report.readOnlyInput !== true ||
      report.workerTerminated !== true ||
      !Number.isSafeInteger(report.peakMemoryMiB) || report.peakMemoryMiB < 1 ||
      report.peakMemoryMiB > jobPolicy.limits.memoryMiB ||
      !Number.isSafeInteger(report.wallMilliseconds) || report.wallMilliseconds < 1 ||
      report.wallMilliseconds > jobPolicy.limits.wallMilliseconds ||
      !Number.isSafeInteger(report.outputBytes) || report.outputBytes < 0 ||
      report.outputBytes > jobPolicy.limits.outputBytes ||
      !Number.isSafeInteger(report.pageCount) || report.pageCount < 1 ||
      report.pageCount > jobPolicy.limits.pages ||
      !SHA256.test(report.outputSha256 || "") ||
      typeof report.attestationRef !== "string" || !ID.test(report.attestationRef)) {
    fail("office_worker_completion_report_invalid");
  }
  return Object.freeze({
    jobId: jobPolicy.jobId,
    sourceId: jobPolicy.sourceId,
    inputSha256: report.inputSha256,
    outputSha256: report.outputSha256,
    outputBytes: report.outputBytes,
    pageCount: report.pageCount,
    status: "supervisor_report_shape_valid_untrusted",
    signatureVerificationRequired: true,
    trustedExecutionNotEstablished: true
  });
}
