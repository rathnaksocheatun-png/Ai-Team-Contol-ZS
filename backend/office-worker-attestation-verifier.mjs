import { createHash, createPublicKey, verify as verifySignature } from "node:crypto";

const SHA256 = /^sha256:[a-f0-9]{64}$/;
const ID = /^[A-Za-z0-9_-]{1,128}$/;
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const REQUIRED_EVIDENCE = Object.freeze([
  "input_digest_rechecked", "network_namespace_disabled", "read_only_input_mount",
  "ephemeral_output_quota_enforced", "memory_limit_enforced",
  "wall_timeout_enforced", "worker_terminated"
]);

export class OfficeAttestationError extends Error {
  constructor(code) { super(code); this.name = "OfficeAttestationError"; this.code = code; }
}
function fail(code) { throw new OfficeAttestationError(code); }
function isRecord(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }
function canonical(value, depth = 0) {
  if (depth > 16) fail("office_attestation_payload_too_deep");
  if (value === null || typeof value === "boolean" || typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number" && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(item => canonical(item, depth + 1)).join(",") + "]";
  if (isRecord(value)) {
    const keys = Object.keys(value).sort();
    if (keys.length > 100) fail("office_attestation_payload_too_large");
    return "{" + keys.map(key => {
      if (["__proto__", "constructor", "prototype"].includes(key)) fail("office_attestation_payload_key_invalid");
      return JSON.stringify(key) + ":" + canonical(value[key], depth + 1);
    }).join(",") + "}";
  }
  fail("office_attestation_payload_value_invalid");
}
function parseTrustedKeys(trustedKeys) {
  if (!Array.isArray(trustedKeys) || trustedKeys.length < 1 || trustedKeys.length > 10) {
    fail("office_attestation_trust_store_invalid");
  }
  const map = new Map();
  for (const item of trustedKeys) {
    if (!isRecord(item) || !ID.test(item.keyId || "") || typeof item.publicKeyPem !== "string" ||
        item.publicKeyPem.length > 16_384 || map.has(item.keyId)) fail("office_attestation_trust_key_invalid");
    let key;
    try { key = createPublicKey(item.publicKeyPem); } catch { fail("office_attestation_trust_key_invalid"); }
    if (key.asymmetricKeyType !== "ed25519") fail("office_attestation_algorithm_not_allowed");
    map.set(item.keyId, key);
  }
  return map;
}

/** Hashes bytes on the trusted backend; callers must pass the exact immutable object bytes. */
export function calculateOfficeSha256(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 1 || bytes.byteLength > 100 * 1024 * 1024) {
    fail("office_attestation_bytes_invalid");
  }
  return "sha256:" + createHash("sha256").update(bytes).digest("hex");
}

/**
 * Verifies a supervisor-signed Ed25519 attestation against a pinned trusted key.
 * The signed payload is canonical JSON; unknown keys, algorithms, evidence gaps,
 * identity/digest mismatches, and resource overruns fail closed.
 */
export function verifyOfficeWorkerAttestation({ envelope, trustedKeys, jobPolicy, expectedOutputSha256 } = {}) {
  if (!isRecord(envelope) || envelope.algorithm !== "Ed25519" ||
      !ID.test(envelope.keyId || "") || typeof envelope.signature !== "string" ||
      envelope.signature.length > 256 || !BASE64.test(envelope.signature) ||
      !isRecord(envelope.payload) || !isRecord(jobPolicy) ||
      jobPolicy.status !== "job_policy_only_not_executed" ||
      !SHA256.test(expectedOutputSha256 || "")) fail("office_attestation_envelope_invalid");
  const key = parseTrustedKeys(trustedKeys).get(envelope.keyId);
  if (!key) fail("office_attestation_key_not_trusted");

  const payload = envelope.payload;
  const limits = jobPolicy.limits;
  if (payload.schemaVersion !== 1 || payload.jobId !== jobPolicy.jobId ||
      payload.sourceId !== jobPolicy.sourceId || payload.status !== "completed" ||
      payload.inputSha256 !== jobPolicy.input.expectedSha256 ||
      payload.outputSha256 !== expectedOutputSha256 ||
      !Number.isSafeInteger(payload.outputBytes) || payload.outputBytes < 0 ||
      payload.outputBytes > limits.outputBytes ||
      !Number.isSafeInteger(payload.pageCount) || payload.pageCount < 1 ||
      payload.pageCount > limits.pages ||
      !Number.isSafeInteger(payload.peakMemoryMiB) || payload.peakMemoryMiB < 1 ||
      payload.peakMemoryMiB > limits.memoryMiB ||
      !Number.isSafeInteger(payload.wallMilliseconds) || payload.wallMilliseconds < 1 ||
      payload.wallMilliseconds > limits.wallMilliseconds ||
      payload.networkDisabled !== true || payload.credentialsAvailable !== false ||
      payload.hostFilesystemMounted !== false || payload.readOnlyInput !== true ||
      payload.workerTerminated !== true ||
      !Array.isArray(payload.evidence) ||
      REQUIRED_EVIDENCE.some(item => !payload.evidence.includes(item)) ||
      payload.evidence.some(item => typeof item !== "string" || item.length > 80)) {
    fail("office_attestation_claims_invalid");
  }

  const signature = Buffer.from(envelope.signature, "base64");
  if (signature.length !== 64 || signature.toString("base64") !== envelope.signature) {
    fail("office_attestation_signature_encoding_invalid");
  }
  let valid = false;
  try {
    valid = verifySignature(null, Buffer.from(canonical(payload), "utf8"), key, signature);
  } catch {
    fail("office_attestation_signature_invalid");
  }
  if (!valid) fail("office_attestation_signature_invalid");

  return Object.freeze({
    jobId: payload.jobId,
    sourceId: payload.sourceId,
    inputSha256: payload.inputSha256,
    outputSha256: payload.outputSha256,
    outputBytes: payload.outputBytes,
    pageCount: payload.pageCount,
    status: "trusted_supervisor_attestation_verified",
    keyId: envelope.keyId,
    algorithm: "Ed25519",
    evidence: Object.freeze([...REQUIRED_EVIDENCE]),
    verified: true
  });
}
