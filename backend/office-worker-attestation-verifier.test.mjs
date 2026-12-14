import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import {
  calculateOfficeSha256,
  verifyOfficeWorkerAttestation
} from "./office-worker-attestation-verifier.mjs";
import { createOfficeQuarantineRecord, createOfficeParserJobPolicy } from "./office-file-processing-policy.mjs";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const publicKeyPem = publicKey.export({ type: "spki", format: "pem" });
const hash = "sha256:" + "a".repeat(64);
const outputHash = "sha256:" + "b".repeat(64);
const jobPolicy = createOfficeParserJobPolicy({
  jobId: "job-1",
  quarantine: createOfficeQuarantineRecord({
    sourceId: "source-1", format: "pptx", byteLength: 1024,
    ownerSubject: "owner-1", privateObjectRef: "object-1", sha256: hash
  }),
  requestedPages: 10
});
const payload = () => ({
  schemaVersion: 1, jobId: "job-1", sourceId: "source-1", status: "completed",
  inputSha256: hash, outputSha256: outputHash, outputBytes: 4096, pageCount: 5,
  peakMemoryMiB: 128, wallMilliseconds: 5000,
  networkDisabled: true, credentialsAvailable: false, hostFilesystemMounted: false,
  readOnlyInput: true, workerTerminated: true,
  evidence: [
    "input_digest_rechecked", "network_namespace_disabled", "read_only_input_mount",
    "ephemeral_output_quota_enforced", "memory_limit_enforced",
    "wall_timeout_enforced", "worker_terminated"
  ]
});
function envelope(claims = payload(), key = privateKey) {
  const canonical = JSON.stringify(claims, Object.keys(claims).sort());
  // The test payload is flat, so sorted top-level serialization is canonical.
  return { algorithm: "Ed25519", keyId: "supervisor-key-1",
    signature: sign(null, Buffer.from(canonical), key).toString("base64"), payload: claims };
}
const trustedKeys = [{ keyId: "supervisor-key-1", publicKeyPem }];

test("verifies a valid signed supervisor attestation", () => {
  const result = verifyOfficeWorkerAttestation({
    envelope: envelope(), trustedKeys, jobPolicy, expectedOutputSha256: outputHash
  });
  assert.equal(result.verified, true);
  assert.equal(result.status, "trusted_supervisor_attestation_verified");
  assert.equal(result.algorithm, "Ed25519");
});

test("rejects untrusted key IDs and unsupported algorithms", () => {
  assert.throws(() => verifyOfficeWorkerAttestation({
    envelope: { ...envelope(), keyId: "unknown-key" }, trustedKeys, jobPolicy, expectedOutputSha256: outputHash
  }), { code: "office_attestation_key_not_trusted" });
  assert.throws(() => verifyOfficeWorkerAttestation({
    envelope: { ...envelope(), algorithm: "RSA-SHA256" }, trustedKeys, jobPolicy, expectedOutputSha256: outputHash
  }), { code: "office_attestation_envelope_invalid" });
});

test("rejects modified payloads and invalid signatures", () => {
  const signed = envelope();
  signed.payload.outputBytes = 9999;
  assert.throws(() => verifyOfficeWorkerAttestation({
    envelope: signed, trustedKeys, jobPolicy, expectedOutputSha256: outputHash
  }), { code: "office_attestation_signature_invalid" });
  const bad = envelope();
  bad.signature = Buffer.alloc(64).toString("base64");
  assert.throws(() => verifyOfficeWorkerAttestation({
    envelope: bad, trustedKeys, jobPolicy, expectedOutputSha256: outputHash
  }), { code: "office_attestation_signature_invalid" });
});

test("rejects missing isolation evidence, wrong digests, and resource overruns", () => {
  const missing = payload(); missing.evidence.pop();
  assert.throws(() => verifyOfficeWorkerAttestation({
    envelope: envelope(missing), trustedKeys, jobPolicy, expectedOutputSha256: outputHash
  }), { code: "office_attestation_claims_invalid" });
  const wrongDigest = payload(); wrongDigest.inputSha256 = outputHash;
  assert.throws(() => verifyOfficeWorkerAttestation({
    envelope: envelope(wrongDigest), trustedKeys, jobPolicy, expectedOutputSha256: outputHash
  }), { code: "office_attestation_claims_invalid" });
  const over = payload(); over.peakMemoryMiB = 2048;
  assert.throws(() => verifyOfficeWorkerAttestation({
    envelope: envelope(over), trustedKeys, jobPolicy, expectedOutputSha256: outputHash
  }), { code: "office_attestation_claims_invalid" });
});

test("calculates SHA-256 for exact bounded byte input", () => {
  const bytes = new TextEncoder().encode("office-file");
  assert.match(calculateOfficeSha256(bytes), /^sha256:[a-f0-9]{64}$/);
  assert.throws(() => calculateOfficeSha256(new Uint8Array()), { code: "office_attestation_bytes_invalid" });
});
