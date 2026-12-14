import test from "node:test";
import assert from "node:assert/strict";
import {
  createPdfContentReviewSnapshot,
  applyPdfContentReviewDecisions,
  buildReviewedPdfAiInput
} from "./pdf-content-review.mjs";

function sample() {
  return createPdfContentReviewSnapshot({
    sourceId: "pdf_source_1",
    sourcePageCount: 2,
    records: [
      { recordId: "native_1", pageNumber: 1, origin: "native_text", text: "Original heading", confidence: 0.99, sourceLocation: { blockIndex: 0 } },
      { recordId: "ocr_2", pageNumber: 2, origin: "ocr_text", text: "OCR result", confidence: 0.62, sourceLocation: { blockIndex: 1 } },
      { recordId: "table_3", pageNumber: 2, origin: "native_text", text: "120", confidence: null, sourceLocation: { blockIndex: 2, rowIndex: 0, columnIndex: 1 } }
    ]
  });
}

test("creates source-mapped immutable review records and confidence bands", () => {
  const snapshot = sample();
  assert.equal(snapshot.reviewStatus, "pending");
  assert.equal(snapshot.records[0].confidenceBand, "high");
  assert.equal(snapshot.records[1].confidenceBand, "low");
  assert.equal(snapshot.records[2].confidenceBand, "unknown");
  assert.equal(snapshot.records[2].sourceLocation.columnIndex, 1);
  assert.equal(snapshot.records[0].originalText, "Original heading");
  assert.equal(snapshot.records[0].reviewedText, null);
});

test("rejects invalid source ids, page mapping, duplicate ids, and malformed locations", () => {
  assert.throws(() => createPdfContentReviewSnapshot({ sourceId: "../x", sourcePageCount: 1, records: [] }), /pdf_review_input_invalid/);
  assert.throws(() => createPdfContentReviewSnapshot({
    sourceId: "s1", sourcePageCount: 1, records: [
      { recordId: "r1", pageNumber: 2, origin: "native_text", text: "x", sourceLocation: { blockIndex: 0 } }
    ]
  }), /pdf_review_page_mapping_invalid/);
  assert.throws(() => createPdfContentReviewSnapshot({
    sourceId: "s1", sourcePageCount: 1, records: [
      { recordId: "r1", pageNumber: 1, origin: "native_text", text: "x", sourceLocation: { blockIndex: 0 } },
      { recordId: "r1", pageNumber: 1, origin: "native_text", text: "y", sourceLocation: { blockIndex: 1 } }
    ]
  }), /pdf_review_record_id_invalid/);
  assert.throws(() => createPdfContentReviewSnapshot({
    sourceId: "s1", sourcePageCount: 1, records: [
      { recordId: "r1", pageNumber: 1, origin: "native_text", text: "x", sourceLocation: { blockIndex: -1 } }
    ]
  }), /pdf_review_source_location_invalid/);
});

test("requires explicit decisions for every record and low-confidence confirmation", () => {
  const snapshot = sample();
  assert.throws(() => applyPdfContentReviewDecisions(snapshot, []), /pdf_review_decisions_incomplete/);
  assert.throws(() => applyPdfContentReviewDecisions(snapshot, [
    { recordId: "native_1", status: "accepted" },
    { recordId: "ocr_2", status: "accepted" },
    { recordId: "table_3", status: "accepted" }
  ]), /pdf_review_low_confidence_confirmation_required/);
});

test("keeps original text unchanged when user edits and confirms low-confidence OCR", () => {
  const snapshot = sample();
  const reviewed = applyPdfContentReviewDecisions(snapshot, [
    { recordId: "native_1", status: "accepted" },
    { recordId: "ocr_2", status: "edited", reviewedText: "Corrected OCR", confirmedLowConfidence: true },
    { recordId: "table_3", status: "accepted" }
  ]);
  assert.equal(reviewed.reviewStatus, "review_complete");
  assert.equal(reviewed.records[1].originalText, "OCR result");
  assert.equal(reviewed.records[1].reviewedText, "Corrected OCR");
  assert.equal(snapshot.records[1].originalText, "OCR result");
  assert.equal(snapshot.records[1].reviewStatus, "pending");
});

test("sends only reviewed accepted/edited records to AI and retains rejected records in review history", () => {
  const reviewed = applyPdfContentReviewDecisions(sample(), [
    { recordId: "native_1", status: "accepted" },
    { recordId: "ocr_2", status: "rejected", confirmedLowConfidence: true },
    { recordId: "table_3", status: "edited", reviewedText: "125" }
  ]);
  const aiInput = buildReviewedPdfAiInput(reviewed);
  assert.equal(aiInput.contentStatus, "user_reviewed");
  assert.equal(aiInput.records.length, 2);
  assert.deepEqual(aiInput.records.map(record => record.text), ["Original heading", "125"]);
  assert.equal(reviewed.records[1].reviewStatus, "rejected");
});

test("blocks AI input until every record has an explicit decision", () => {
  const snapshot = sample();
  assert.throws(() => buildReviewedPdfAiInput(snapshot), /pdf_review_not_complete/);
});

test("rejects duplicate and invalid review decisions", () => {
  const snapshot = sample();
  assert.throws(() => applyPdfContentReviewDecisions(snapshot, [
    { recordId: "native_1", status: "accepted" },
    { recordId: "native_1", status: "accepted" },
    { recordId: "table_3", status: "accepted" }
  ]), /pdf_review_decision_invalid/);
});
