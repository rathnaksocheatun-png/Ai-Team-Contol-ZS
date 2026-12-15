import test from "node:test";
import assert from "node:assert/strict";
import { createPdfParserRuntimePolicy, validatePdfParserSupervisorAttestation } from "./pdf-parser-runtime-policy.mjs";

const policy = () => createPdfParserRuntimePolicy({ jobId: "job-1", sourceId: "pdf-1", inputBytes: 4096, requestedPages: 12 });
const attestation = overrides => ({
  jobId: "job-1", sourceId: "pdf-1",
  isolationVerified: true, networkDisabled: true, readOnlyRuntime: true,
  unprivileged: true, credentialsProvided: false, hostMountsProvided: false,
  exitStatus: "completed", peakMemoryMiB: 256, cpuMilliseconds: 1000,
  wallMilliseconds: 2000, outputBytes: 10000, pageCount: 12,
  ...overrides
});

test("creates a restrictive policy without claiming execution", () => {
  const result = policy();
  assert.equal(result.status, "policy_only_not_executed");
  assert.equal(result.sandbox.network, "disabled");
  assert.equal(result.sandbox.credentials, "none");
  assert.equal(result.limits.childProcesses, 0);
  assert.ok(result.requiredCapabilities.includes("process_termination"));
});

test("rejects unsafe identities and invalid resource requests", () => {
  assert.throws(() => createPdfParserRuntimePolicy({ jobId: "../bad", sourceId: "s", inputBytes: 10 }), { code: "pdf_runtime_identity_invalid" });
  assert.throws(() => createPdfParserRuntimePolicy({ jobId: "j", sourceId: "s", inputBytes: 50 * 1024 * 1024 + 1 }), { code: "pdf_runtime_input_size_invalid" });
  assert.throws(() => createPdfParserRuntimePolicy({ jobId: "j", sourceId: "s", inputBytes: 100, requestedPages: 501 }), { code: "pdf_runtime_page_limit_invalid" });
});

test("accepts a matching fully isolated supervisor attestation as untrusted output", () => {
  const result = validatePdfParserSupervisorAttestation(attestation(), policy());
  assert.equal(result.status, "supervisor_attested_untrusted_output");
  assert.equal(result.parserOutputMustStillBeValidated, true);
});

test("rejects missing isolation controls and credential or mount access", () => {
  for (const patch of [
    { networkDisabled: false }, { readOnlyRuntime: false },
    { isolationVerified: false }, { credentialsProvided: true },
    { hostMountsProvided: true }, { unprivileged: false }
  ]) {
    assert.throws(() => validatePdfParserSupervisorAttestation(attestation(patch), policy()), { code: "pdf_runtime_isolation_not_verified" });
  }
});

test("rejects timeouts, abnormal exits and resource-limit overruns", () => {
  assert.throws(() => validatePdfParserSupervisorAttestation(attestation({ exitStatus: "timed_out" }), policy()), { code: "pdf_runtime_job_not_completed" });
  assert.throws(() => validatePdfParserSupervisorAttestation(attestation({ peakMemoryMiB: 1025 }), policy()), { code: "pdf_runtime_resource_limit_exceeded" });
  assert.throws(() => validatePdfParserSupervisorAttestation(attestation({ cpuMilliseconds: 120001 }), policy()), { code: "pdf_runtime_resource_limit_exceeded" });
  assert.throws(() => validatePdfParserSupervisorAttestation(attestation({ outputBytes: 20 * 1024 * 1024 + 1 }), policy()), { code: "pdf_runtime_resource_limit_exceeded" });
  assert.throws(() => validatePdfParserSupervisorAttestation(attestation({ pageCount: 13 }), policy()), { code: "pdf_runtime_resource_limit_exceeded" });
});

test("rejects mismatched job and source identifiers", () => {
  assert.throws(() => validatePdfParserSupervisorAttestation(attestation({ jobId: "other" }), policy()), { code: "pdf_runtime_attestation_identity_mismatch" });
});
