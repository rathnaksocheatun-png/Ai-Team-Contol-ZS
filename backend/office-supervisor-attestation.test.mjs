import test from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import {
  serializeOfficeSupervisorAttestationPayload,
  verifyOfficeSupervisorAttestation
} from "./office-supervisor-attestation.mjs";
import { createOfficeParserJobPolicy, createOfficeQuarantineRecord } from "./office-file-processing-policy.mjs";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const publicKeyPem = publicKey.export({ type: "spki", format: "pem" });
const fingerprint = createHash("sha256").update(publicKey.export({ type: "spki", format: "der" })).digest("hex");
const inputHash = "sha256:" + "a".repeat(64);
const outputHash = "sha256:" + "b".repeat(64);
const now = 1_800_000_000_000;

function jobPolicy() {
  const quarantine = createOfficeQuarantineRecord({
    sourceId: "source-1", format: "pptx", byteLength: 2048,
    ownerSubject: "oidc-subject-1", privateObjectRef: "object-1", sha256: inputHash
  });
  return createOfficeParserJobPolicy({ jobId: "job-1", quarantine, requestedPages: 50 });
}
function payload(overrides = {}) {
  return {
    attestationVersion: 1, supervisorId: "office-supervisor-prod", nonce: "nonce-123",
    issuedAt: now - 1000, expiresAt: now + 60_000,
    jobId: "job-1", sourceId: "source-1", inputSha256: inputHash,
    outputSha256: outputHash, outputBytes: 4096, pageCount: 12,
    peakMemoryMiB: 256, wallMilliseconds: 5000,
    networkDisabled: true, credentialsAvailable: false, hostFilesystemMounted: false,
    readOnlyInput: true, workerTerminated: true, ...overrides
  };
}
function envelope(p = payload()) {
  const signature = sign(null, Buffer.from(serializeOfficeSupervisorAttestationPayload(p)), privateKey).toString("base64");
  return { payload: p, signature };
}
function verifyEnvelope(value, overrides = {}) {
  return verifyOfficeSupervisorAttestation({
    envelope: value, jobPolicy: jobPolicy(), pinnedPublicKeyPem: publicKeyPem,
    expectedSupervisorId: "office-supervisor-prod", expectedPublicKeySha256: fingerprint,
    now, ...overrides
  });
}

test("verifies a valid Ed25519 supervisor attestation and returns bounded claims", () => {
  const result = verifyEnvelope(envelope());
  assert.equal(result.signatureVerified, true);
  assert.equal(result.status, "signature_verified_claims_untrusted_until_nonce_consumed_and_outputs_rechecked");
  assert.equal(result.outputSha256, outputHash);
  assert.equal(result.durableReplayProtectionRequired, true);
});

test("rejects modified payload after signature creation", () => {
  const signed = envelope();
  signed.payload = { ...signed.payload, outputBytes: 9000 };
  assert.throws(() => verifyEnvelope(signed), { code: "office_attestation_signature_invalid" });
});

test("rejects mismatched job, source, input digest and supervisor identity", () => {
  assert.throws(() => verifyEnvelope(envelope(payload({ jobId: "other-job" }))), { code: "office_attestation_payload_invalid" });
  assert.throws(() => verifyEnvelope(envelope(payload({ sourceId: "other-source" }))), { code: "office_attestation_payload_invalid" });
  assert.throws(() => verifyEnvelope(envelope(payload({ inputSha256: outputHash }))), { code: "office_attestation_payload_invalid" });
  assert.throws(() => verifyEnvelope(envelope(payload({ supervisorId: "untrusted-worker" }))), { code: "office_attestation_supervisor_mismatch" });
});

test("rejects expired, overlong and future-issued attestations", () => {
  assert.throws(() => verifyEnvelope(envelope(payload({ expiresAt: now - 1 }))), { code: "office_attestation_payload_invalid" });
  assert.throws(() => verifyEnvelope(envelope(payload({ expiresAt: now + 400_000 }))), { code: "office_attestation_payload_invalid" });
  assert.throws(() => verifyEnvelope(envelope(payload({ issuedAt: now + 60_000 }))), { code: "office_attestation_payload_invalid" });
});

test("rejects resource limit violations and isolation claims that fail closed", () => {
  assert.throws(() => verifyEnvelope(envelope(payload({ peakMemoryMiB: 2048 }))), { code: "office_attestation_payload_invalid" });
  assert.throws(() => verifyEnvelope(envelope(payload({ networkDisabled: false }))), { code: "office_attestation_payload_invalid" });
  assert.throws(() => verifyEnvelope(envelope(payload({ credentialsAvailable: true }))), { code: "office_attestation_payload_invalid" });
});

test("rejects key fingerprint mismatch and non-Ed25519 key", () => {
  assert.throws(() => verifyEnvelope(envelope(), { expectedPublicKeySha256: "c".repeat(64) }),
    { code: "office_attestation_key_fingerprint_mismatch" });
  assert.throws(() => verifyEnvelope(envelope(), { pinnedPublicKeyPem: "not a key" }),
    { code: "office_attestation_public_key_invalid" });
});

test("rejects invalid signature encoding and missing verification configuration", () => {
  assert.throws(() => verifyEnvelope({ payload: payload(), signature: "not-base64" }),
    { code: "office_attestation_configuration_invalid" });
  assert.throws(() => verifyOfficeSupervisorAttestation({}), { code: "office_attestation_configuration_invalid" });
});
