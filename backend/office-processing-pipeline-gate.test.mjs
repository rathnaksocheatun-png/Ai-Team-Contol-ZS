import test from "node:test";
import assert from "node:assert/strict";
import { evaluateOfficeProcessingGate } from "./office-processing-pipeline-gate.mjs";

const sourceDigest = "sha256:" + "a".repeat(64);
const outputDigest = "sha256:" + "b".repeat(64);
const valid = () => ({
  source: { sourceId: "doc-1", sourceType: "pptx", sha256: sourceDigest, immutable: true },
  output: { sourceId: "doc-1", sourceType: "pptx", sha256: outputDigest },
  packageReport: {
    status: "verified", sourceId: "doc-1", sourceDigest,
    format: "pptx", activeContentRejected: true
  },
  relationshipReport: {
    status: "normalized_untrusted", sourceId: "doc-1",
    readyForAdminReview: true, issueCount: 0
  },
  extractionReport: {
    status: "normalized_untrusted", sourceId: "doc-1",
    sourceType: "pptx", unsupportedObjectCount: 0,
    unitCount: 4, recordCount: 26
  },
  reviewReport: {
    status: "review_complete", sourceId: "doc-1",
    reviewedRecordCount: 26, acceptedRecordCount: 20,
    editedRecordCount: 4, rejectedRecordCount: 2
  },
  preservationReport: {
    status: "preservation_verified", exportAllowed: true,
    sourceId: "doc-1", sourceType: "pptx",
    sourceDigest, outputDigest, issueCount: 0
  }
});

test("passes all verified pipeline contracts but never directly authorizes export", () => {
  const result = evaluateOfficeProcessingGate(valid());
  assert.equal(result.gatePassed, true);
  assert.equal(result.status, "ready_for_separate_export_authorization");
  assert.equal(result.exportAllowed, false);
});

test("blocks when original file is not immutable or digest is malformed", () => {
  const mutable = valid(); mutable.source.immutable = false;
  assert.throws(() => evaluateOfficeProcessingGate(mutable), { code: "office_gate_source_invalid" });
  const badDigest = valid(); badDigest.source.sha256 = "not-a-hash";
  assert.throws(() => evaluateOfficeProcessingGate(badDigest), { code: "office_gate_source_digest_invalid" });
});

test("blocks package, relationship, extraction and unsupported-object gaps", () => {
  const input = valid();
  input.packageReport.activeContentRejected = false;
  input.relationshipReport.issueCount = 1;
  input.extractionReport.unsupportedObjectCount = 1;
  const result = evaluateOfficeProcessingGate(input);
  assert.equal(result.gatePassed, false);
  assert.deepEqual(result.issues.map(issue => issue.code), [
    "package_preflight_not_verified",
    "relationship_mapping_incomplete",
    "office_extraction_incomplete"
  ]);
});

test("blocks incomplete Admin review and invalid review accounting", () => {
  const input = valid();
  input.reviewReport.reviewedRecordCount = 25;
  const result = evaluateOfficeProcessingGate(input);
  assert.equal(result.gatePassed, false);
  assert.ok(result.issues.some(issue => issue.code === "admin_content_review_incomplete"));
});

test("blocks preservation report when source or output digest does not match", () => {
  const input = valid();
  input.preservationReport.outputDigest = sourceDigest;
  const result = evaluateOfficeProcessingGate(input);
  assert.equal(result.gatePassed, false);
  assert.ok(result.issues.some(issue => issue.code === "content_preservation_not_verified"));
});

test("blocks mismatched output identity and source type", () => {
  const input = valid();
  input.output.sourceId = "another-document";
  assert.throws(() => evaluateOfficeProcessingGate(input), { code: "office_gate_output_identity_mismatch" });
});
