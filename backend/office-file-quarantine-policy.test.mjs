import test from "node:test";
import assert from "node:assert/strict";
import {
  createOfficeFileQuarantineRecord,
  transitionOfficeFileQuarantine,
  authorizeOfficeFileAccess,
  OFFICE_FILE_QUARANTINE_POLICY
} from "./office-file-quarantine-policy.mjs";

const owner = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const digest = "sha256:" + "a".repeat(64);
const now = "2026-12-15T00:00:00.000Z";
function makeFile(overrides = {}) {
  let n = 0;
  return createOfficeFileQuarantineRecord({
    ownerUserId: owner, sourceId: "source-1", sourceType: "pdf",
    byteLength: 128, sha256: digest, ...overrides
  }, { makeOpaqueId: () => "opaque-" + (++n), now });
}
const preflight = {
  acceptedForQuarantine: true,
  processingStatus: "preflight_only",
  parserRequired: true,
  byteLength: 128
};

test("creates a metadata-only private quarantine record", () => {
  const file = makeFile();
  assert.equal(file.status, "quarantined");
  assert.equal(file.contentTrust, "untrusted");
  assert.equal(file.processingAllowed, false);
  assert.equal(file.storageStatus, "not_stored_contract_only");
  assert.equal(file.storageKey, "opaque-2");
  assert.equal(OFFICE_FILE_QUARANTINE_POLICY.uploadEnabled, false);
});

test("rejects invalid source type, size, digest, and unsafe retention", () => {
  assert.throws(() => makeFile({ sourceType: "exe" }), { code: "office_file_quarantine_request_invalid" });
  assert.throws(() => makeFile({ byteLength: 50 * 1024 * 1024 + 1 }), { code: "office_file_quarantine_request_invalid" });
  assert.throws(() => makeFile({ sha256: "bad" }), { code: "office_file_quarantine_request_invalid" });
  assert.throws(() => createOfficeFileQuarantineRecord({
    ownerUserId: owner, sourceId: "s", sourceType: "pdf", byteLength: 128, sha256: digest
  }, { makeOpaqueId: () => "id", retentionMilliseconds: 8 * 24 * 60 * 60 * 1000 }), {
    code: "office_file_quarantine_request_invalid"
  });
});

test("preflight acceptance never removes quarantine or permits processing", () => {
  const result = transitionOfficeFileQuarantine(makeFile(), "preflight_pass", {
    preflight, now
  });
  assert.equal(result.status, "preflight_passed_quarantined");
  assert.equal(result.contentTrust, "untrusted");
  assert.equal(result.processingAllowed, false);
});

test("preflight evidence must match file length and explicit parser requirement", () => {
  assert.throws(() => transitionOfficeFileQuarantine(makeFile(), "preflight_pass", {
    preflight: { ...preflight, byteLength: 999 }, now
  }), { code: "office_file_preflight_evidence_invalid" });
  assert.throws(() => transitionOfficeFileQuarantine(makeFile(), "preflight_pass", {
    preflight: { ...preflight, parserRequired: false }, now
  }), { code: "office_file_preflight_evidence_invalid" });
});

test("rejection requires a bounded safe error code and is terminal", () => {
  const rejected = transitionOfficeFileQuarantine(makeFile(), "reject", {
    safeErrorCode: "pdf_active_content_detected", now
  });
  assert.equal(rejected.status, "rejected");
  assert.throws(() => transitionOfficeFileQuarantine(rejected, "delete", {
    actorRole: "owner", actorUserId: owner, now
  }), { code: "office_file_quarantine_terminal" });
});

test("retention expiry is enforced", () => {
  const file = makeFile();
  assert.throws(() => transitionOfficeFileQuarantine(file, "expire", { now }), {
    code: "office_file_retention_not_expired"
  });
  const expired = transitionOfficeFileQuarantine(file, "expire", {
    now: new Date(Date.parse(file.expiresAt) + 1).toISOString()
  });
  assert.equal(expired.status, "expired");
});

test("owner can request deletion, but policy does not claim physical deletion", () => {
  const file = makeFile();
  assert.throws(() => transitionOfficeFileQuarantine(file, "delete", {
    actorRole: "owner", actorUserId: other, now
  }), { code: "office_file_delete_forbidden" });
  const deleted = transitionOfficeFileQuarantine(file, "delete", {
    actorRole: "owner", actorUserId: owner, now
  });
  assert.equal(deleted.status, "deleted");
  assert.equal(deleted.storageKey, null);
  assert.equal(deleted.storageStatus, "deletion_requested_not_performed");
});

test("byte access is private to the owner; admin gets metadata only", () => {
  const file = makeFile();
  assert.equal(authorizeOfficeFileAccess(file, {
    actorUserId: owner, actorRole: "owner", action: "read_bytes"
  }).allowed, true);
  assert.equal(authorizeOfficeFileAccess(file, {
    actorUserId: other, actorRole: "member", action: "read_bytes"
  }).allowed, false);
  assert.equal(authorizeOfficeFileAccess(file, {
    actorUserId: other, actorRole: "admin", action: "read_metadata"
  }).allowed, true);
  assert.equal(authorizeOfficeFileAccess(file, {
    actorUserId: other, actorRole: "admin", action: "read_bytes"
  }).allowed, false);
});

test("worker and member gallery cannot process or publish quarantined source files", () => {
  const file = makeFile();
  assert.equal(authorizeOfficeFileAccess(file, {
    actorUserId: other, actorRole: "worker", action: "process"
  }).allowed, false);
  assert.equal(authorizeOfficeFileAccess(file, {
    actorUserId: other, actorRole: "member_gallery", action: "publish_member_media"
  }).allowed, false);
});
