import { createHash, createPublicKey, verify } from "node:crypto";

const ID = /^[A-Za-z0-9_-]{1,128}$/;
const SHA256 = /^sha256:[a-f0-9]{64}$/;
const SIGNATURE = /^[A-Za-z0-9+/]{86}==$/;
const PAYLOAD_KEYS = Object.freeze([
  "attestationVersion", "supervisorId", "nonce", "issuedAt", "expiresAt",
  "jobId", "sourceId", "inputSha256", "outputSha256", "outputBytes", "pageCount",
  "peakMemoryMiB", "wallMilliseconds", "networkDisabled", "credentialsAvailable",
  "hostFilesystemMounted", "readOnlyInput", "workerTerminated"
]);
const MAX_ATTESTATION_TTL_MS = 5 * 60 * 1000;
const MAX_CLOCK_SKEW_MS = 30 * 1000;

export class OfficeSupervisorVerificationError extends Error {
  constructor(code) {
    super(code);
    this.name = "OfficeSupervisorVerificationError";
    this.code = code;
  }
}
function fail(code) { throw new OfficeSupervisorVerificationError(code); }
function isRecord(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }

function canonicalize(value) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) fail("office_attestation_payload_invalid");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return "[" + value.map(canonicalize).join(",") + "]";
  if (!isRecord(value)) fail("office_attestation_payload_invalid");
  const keys = Object.keys(value).sort();
  return "{" + keys.map((key) => JSON.stringify(key) + ":" + canonicalize(value[key])).join(",") + "}";
}

/** Canonical bytes that the trusted supervisor must sign with its Ed25519 private key. */
export function serializeOfficeSupervisorAttestationPayload(payload) {
  if (!isRecord(payload)) fail("office_attestation_payload_invalid");
  return canonicalize(payload);
}

function validatePayloadShape(payload, jobPolicy, now) {
  if (!isRecord(payload) || Object.keys(payload).length !== PAYLOAD_KEYS.length ||
      PAYLOAD_KEYS.some((key) => !Object.hasOwn(payload, key)) ||
      payload.attestationVersion !== 1 ||
      typeof payload.supervisorId !== "string" || !ID.test(payload.supervisorId) ||
      typeof payload.nonce !== "string" || !ID.test(payload.nonce) ||
      payload.jobId !== jobPolicy.jobId || payload.sourceId !== jobPolicy.sourceId ||
      payload.inputSha256 !== jobPolicy.input.expectedSha256 ||
      !SHA256.test(payload.outputSha256 || "") ||
      !Number.isSafeInteger(payload.outputBytes) || payload.outputBytes < 0 ||
      payload.outputBytes > jobPolicy.limits.outputBytes ||
      !Number.isSafeInteger(payload.pageCount) || payload.pageCount < 1 ||
      payload.pageCount > jobPolicy.limits.pages ||
      !Number.isSafeInteger(payload.peakMemoryMiB) || payload.peakMemoryMiB < 1 ||
      payload.peakMemoryMiB > jobPolicy.limits.memoryMiB ||
      !Number.isSafeInteger(payload.wallMilliseconds) || payload.wallMilliseconds < 1 ||
      payload.wallMilliseconds > jobPolicy.limits.wallMilliseconds ||
      payload.networkDisabled !== true || payload.credentialsAvailable !== false ||
      payload.hostFilesystemMounted !== false || payload.readOnlyInput !== true ||
      payload.workerTerminated !== true ||
      !Number.isSafeInteger(payload.issuedAt) || !Number.isSafeInteger(payload.expiresAt) ||
      payload.issuedAt > now + MAX_CLOCK_SKEW_MS ||
      payload.expiresAt <= now ||
      payload.expiresAt <= payload.issuedAt ||
      payload.expiresAt - payload.issuedAt > MAX_ATTESTATION_TTL_MS) {
    fail("office_attestation_payload_invalid");
  }
}

function publicKeyFingerprint(publicKey) {
  return createHash("sha256")
    .update(publicKey.export({ type: "spki", format: "der" }))
    .digest("hex");
}

/**
 * Verifies an Ed25519 supervisor signature against a server-pinned public key.
 * This verifies the signed claim only; a trusted supervisor must independently
 * measure/enforce isolation, and the nonce must be consumed atomically in durable storage.
 */
export function verifyOfficeSupervisorAttestation({
  envelope, jobPolicy, pinnedPublicKeyPem, expectedSupervisorId,
  expectedPublicKeySha256, now = Date.now()
} = {}) {
  if (!isRecord(envelope) || !isRecord(envelope.payload) ||
      typeof envelope.signature !== "string" || !SIGNATURE.test(envelope.signature) ||
      !isRecord(jobPolicy) || jobPolicy.status !== "job_policy_only_not_executed" ||
      typeof pinnedPublicKeyPem !== "string" || pinnedPublicKeyPem.length > 8192 ||
      typeof expectedSupervisorId !== "string" || !ID.test(expectedSupervisorId) ||
      typeof expectedPublicKeySha256 !== "string" || !/^[a-f0-9]{64}$/.test(expectedPublicKeySha256) ||
      !Number.isSafeInteger(now)) fail("office_attestation_configuration_invalid");

  const payload = envelope.payload;
  validatePayloadShape(payload, jobPolicy, now);
  if (payload.supervisorId !== expectedSupervisorId) fail("office_attestation_supervisor_mismatch");

  let publicKey;
  try { publicKey = createPublicKey(pinnedPublicKeyPem); }
  catch { fail("office_attestation_public_key_invalid"); }
  if (publicKey.asymmetricKeyType !== "ed25519") fail("office_attestation_key_type_invalid");
  if (publicKeyFingerprint(publicKey) !== expectedPublicKeySha256) {
    fail("office_attestation_key_fingerprint_mismatch");
  }

  const signature = Buffer.from(envelope.signature, "base64");
  if (signature.length !== 64 || signature.toString("base64") !== envelope.signature) {
    fail("office_attestation_signature_invalid");
  }
  let signatureValid = false;
  try {
    signatureValid = verify(
      null,
      Buffer.from(serializeOfficeSupervisorAttestationPayload(payload), "utf8"),
      publicKey,
      signature
    );
  } catch {
    fail("office_attestation_signature_invalid");
  }
  if (!signatureValid) fail("office_attestation_signature_invalid");

  return Object.freeze({
    jobId: payload.jobId,
    sourceId: payload.sourceId,
    supervisorId: payload.supervisorId,
    nonce: payload.nonce,
    inputSha256: payload.inputSha256,
    outputSha256: payload.outputSha256,
    outputBytes: payload.outputBytes,
    pageCount: payload.pageCount,
    resourceUsage: Object.freeze({
      peakMemoryMiB: payload.peakMemoryMiB,
      wallMilliseconds: payload.wallMilliseconds
    }),
    status: "signature_verified_claims_untrusted_until_nonce_consumed_and_outputs_rechecked",
    signatureVerified: true,
    isolationClaimsCryptographicallyBound: true,
    durableReplayProtectionRequired: true,
    outputDigestRecheckRequired: true,
    supervisorRuntimeIndependentlyAuditedRequired: true
  });
}
