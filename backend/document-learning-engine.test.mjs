import test from "node:test";
import assert from "node:assert/strict";
import { createDocumentLearningProposals } from "./document-learning-engine.mjs";

const admin = { actorRole: "admin", adminSubject: "admin-subject", actorSubject: "admin-subject" };
const input = {
  sourceId: "doc-1", sourceType: "pdf",
  extractionStatus: "normalized_untrusted", reviewStatus: "review_complete",
  evidenceRecords: [{ recordId: "p1-b1", pageOrSlide: 1, text: "The approved process requires a backup before migration.", confidence: 0.99 }],
  lessons: [{ category: "lesson", title: "Back up before migration", body: "Create and verify a backup before applying a database migration.", evidenceRecordIds: ["p1-b1"] }]
};

test("creates short evidence-linked proposals pending Admin review for all providers", () => {
  const result = createDocumentLearningProposals(input, admin);
  assert.equal(result.proposalStatus, "pending_admin_review");
  assert.equal(result.proposals.length, 1);
  assert.deepEqual(result.proposals[0].providerScope, ["openai", "anthropic", "google", "deepseek", "xai"]);
  assert.deepEqual(result.proposals[0].evidence, [{ recordId: "p1-b1", pageOrSlide: 1 }]);
  assert.equal(result.originalDocumentStoredInProposal, false);
  assert.equal(result.rawExtractedTextStoredInProposal, false);
  assert.equal(result.memberVisibility, "none");
});

test("rejects non-Admin submissions", () => {
  assert.throws(() => createDocumentLearningProposals(input, { ...admin, actorSubject: "member" }), { code: "document_learning_admin_required" });
});

test("requires normalized and reviewed extraction output", () => {
  assert.throws(() => createDocumentLearningProposals({ ...input, reviewStatus: "pending" }, admin), { code: "document_learning_input_invalid" });
  assert.throws(() => createDocumentLearningProposals({ ...input, extractionStatus: "raw_upload" }, admin), { code: "document_learning_input_invalid" });
});

test("rejects evidence references not present in the reviewed source", () => {
  const bad = { ...input, lessons: [{ ...input.lessons[0], evidenceRecordIds: ["missing"] }] };
  assert.throws(() => createDocumentLearningProposals(bad, admin), { code: "document_learning_lesson_invalid" });
});

test("rejects low-confidence evidence and sensitive lesson content", () => {
  const low = { ...input, evidenceRecords: [{ ...input.evidenceRecords[0], confidence: 0.5 }] };
  assert.throws(() => createDocumentLearningProposals(low, admin), { code: "document_learning_low_confidence_evidence" });
  const sensitive = { ...input, lessons: [{ ...input.lessons[0], containsCredentials: true }] };
  assert.throws(() => createDocumentLearningProposals(sensitive, admin), { code: "document_learning_sensitive_content_blocked" });
});

test("enforces bounded lesson and evidence counts", () => {
  assert.throws(() => createDocumentLearningProposals({ ...input, lessons: Array(21).fill(input.lessons[0]) }, admin), { code: "document_learning_input_invalid" });
  assert.throws(() => createDocumentLearningProposals({ ...input, evidenceRecords: Array(2001).fill(input.evidenceRecords[0]) }, admin), { code: "document_learning_input_invalid" });
});
