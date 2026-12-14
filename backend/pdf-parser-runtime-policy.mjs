const MAX_FILE_BYTES = 50 * 1024 * 1024;
const MAX_PAGES = 500;
const MAX_MEMORY_MB = 1024;
const MAX_CPU_MILLISECONDS = 120_000;
const MAX_WALL_MILLISECONDS = 180_000;
const MAX_OUTPUT_BYTES = 20 * 1024 * 1024;
const ID = /^[A-Za-z0-9_-]{1,128}$/;

export class PdfRuntimePolicyError extends Error {
  constructor(code) { super(code); this.name = "PdfRuntimePolicyError"; this.code = code; }
}
function fail(code) { throw new PdfRuntimePolicyError(code); }

/** Creates a resource policy for a future isolated parser. It does not launch a process. */
export function createPdfParserRuntimePolicy({ jobId, sourceId, inputBytes, requestedPages = MAX_PAGES } = {}) {
  if (typeof jobId !== "string" || !ID.test(jobId) || typeof sourceId !== "string" || !ID.test(sourceId)) {
    fail("pdf_runtime_identity_invalid");
  }
  if (!Number.isSafeInteger(inputBytes) || inputBytes < 16 || inputBytes > MAX_FILE_BYTES) {
    fail("pdf_runtime_input_size_invalid");
  }
  if (!Number.isSafeInteger(requestedPages) || requestedPages < 1 || requestedPages > MAX_PAGES) {
    fail("pdf_runtime_page_limit_invalid");
  }
  return Object.freeze({
    jobId, sourceId,
    sandbox: Object.freeze({
      network: "disabled",
      filesystem: "read_only_except_ephemeral_output",
      credentials: "none",
      hostMounts: "none",
      processPrivileges: "unprivileged",
      executablePath: "server_configured_only"
    }),
    limits: Object.freeze({
      inputBytes,
      pages: requestedPages,
      memoryMiB: MAX_MEMORY_MB,
      cpuMilliseconds: MAX_CPU_MILLISECONDS,
      wallMilliseconds: MAX_WALL_MILLISECONDS,
      outputBytes: MAX_OUTPUT_BYTES,
      childProcesses: 0
    }),
    requiredCapabilities: Object.freeze([
      "isolated_process",
      "network_namespace_disabled",
      "read_only_runtime",
      "ephemeral_output_quota",
      "hard_memory_limit",
      "hard_cpu_limit",
      "wall_clock_timeout",
      "process_termination"
    ]),
    status: "policy_only_not_executed"
  });
}

/** Accepts only a trusted supervisor's completion attestation; not a parser result validator. */
export function validatePdfParserSupervisorAttestation(attestation, policy) {
  if (!attestation || typeof attestation !== "object" || !policy || policy.status !== "policy_only_not_executed") {
    fail("pdf_runtime_attestation_invalid");
  }
  if (attestation.jobId !== policy.jobId || attestation.sourceId !== policy.sourceId) {
    fail("pdf_runtime_attestation_identity_mismatch");
  }
  if (attestation.isolationVerified !== true || attestation.networkDisabled !== true ||
      attestation.readOnlyRuntime !== true || attestation.unprivileged !== true ||
      attestation.credentialsProvided !== false || attestation.hostMountsProvided !== false) {
    fail("pdf_runtime_isolation_not_verified");
  }
  if (attestation.exitStatus !== "completed") fail("pdf_runtime_job_not_completed");
  if (!Number.isSafeInteger(attestation.peakMemoryMiB) || attestation.peakMemoryMiB < 1 ||
      attestation.peakMemoryMiB > policy.limits.memoryMiB ||
      !Number.isSafeInteger(attestation.cpuMilliseconds) || attestation.cpuMilliseconds < 0 ||
      attestation.cpuMilliseconds > policy.limits.cpuMilliseconds ||
      !Number.isSafeInteger(attestation.wallMilliseconds) || attestation.wallMilliseconds < 0 ||
      attestation.wallMilliseconds > policy.limits.wallMilliseconds ||
      !Number.isSafeInteger(attestation.outputBytes) || attestation.outputBytes < 0 ||
      attestation.outputBytes > policy.limits.outputBytes ||
      !Number.isSafeInteger(attestation.pageCount) || attestation.pageCount < 1 ||
      attestation.pageCount > policy.limits.pages) {
    fail("pdf_runtime_resource_limit_exceeded");
  }
  return Object.freeze({
    jobId: policy.jobId,
    sourceId: policy.sourceId,
    status: "supervisor_attested_untrusted_output",
    pageCount: attestation.pageCount,
    outputBytes: attestation.outputBytes,
    resourceUsage: Object.freeze({
      peakMemoryMiB: attestation.peakMemoryMiB,
      cpuMilliseconds: attestation.cpuMilliseconds,
      wallMilliseconds: attestation.wallMilliseconds
    }),
    parserOutputMustStillBeValidated: true
  });
}
