import test from "node:test";
import assert from "node:assert/strict";
import { buildPdfReviewInput } from "./pdf-review-input-builder.mjs";

const extraction = {
  schemaVersion: 1, extractionStatus: "normalized_untrusted", sourcePageCount: 2,
  pages: [
    { pageNumber: 1, blocks: [
      { type: "text", text: "Native paragraph", confidence: 0.99 },
      { type: "table", rows: [["Name", "Score"], ["A", "10"]], confidence: 0.98 },
      { type: "image", imageId: "img1", mimeType: "image/png", width: 100, height: 100, altText: "" }
    ] },
    { pageNumber: 2, blocks: [{ type: "text", text: "Second page", confidence: 0.97 }] }
  ]
};

test("builds a page- and object-mapped review snapshot from normalized native text and tables", () => {
  const result = buildPdfReviewInput({ sourceId: "pdf-1", extraction });
  assert.equal(result.snapshot.reviewStatus, "pending");
  assert.equal(result.snapshot.records.length, 6);
  assert.deepEqual(result.snapshot.records[1].sourceLocation, { blockIndex: 1, rowIndex: 0, columnIndex: 0 });
  assert.equal(result.coverage.extractedPageCount, 2);
  assert.equal(result.readyForAdminReview, false);
  assert.deepEqual(result.coverage.unsupportedObjects, [{ pageNumber: 1, blockIndex: 2, type: "image" }]);
});

test("keeps native text and OCR text as separate evidence records", () => {
  const result = buildPdfReviewInput({
    sourceId: "pdf-1", extraction,
    ocrResults: [{ pageNumber: 2, status: "ocr_untrusted", blocks: [
      { type: "text", text: "OCR alternative", confidence: 0.7, box: { x: 0, y: 0, width: 1, height: 1 } }
    ] }]
  });
  const native = result.snapshot.records.find(item => item.origin === "native_text" && item.pageNumber === 2);
  const ocr = result.snapshot.records.find(item => item.origin === "ocr_text");
  assert.equal(native.originalText, "Second page");
  assert.equal(ocr.originalText, "OCR alternative");
  assert.equal(ocr.confidenceBand, "low");
});

test("reports missing pages instead of silently treating extraction as complete", () => {
  const result = buildPdfReviewInput({
    sourceId: "pdf-2",
    extraction: { ...extraction, pages: [extraction.pages[0]] }
  });
  assert.deepEqual(result.coverage.missingPages, [2]);
  assert.equal(result.readyForAdminReview, false);
});

test("rejects duplicate or out-of-range OCR page results and malformed source pages", () => {
  const ocr = { pageNumber: 1, status: "ocr_untrusted", blocks: [] };
  assert.throws(() => buildPdfReviewInput({ sourceId: "pdf-1", extraction, ocrResults: [ocr, ocr] }), { code: "pdf_review_builder_ocr_invalid" });
  assert.throws(() => buildPdfReviewInput({ sourceId: "pdf-1", extraction: { ...extraction, pages: [{ pageNumber: 3, blocks: [] }] } }), { code: "pdf_review_builder_page_invalid" });
});

test("rejects unknown, duplicate, or malformed records instead of inventing content", () => {
  assert.throws(() => buildPdfReviewInput({ sourceId: "bad id", extraction }), { code: "pdf_review_builder_input_invalid" });
  assert.throws(() => buildPdfReviewInput({ sourceId: "pdf-1", extraction, ocrResults: [{ pageNumber: 1, status: "bad", blocks: [] }] }), { code: "pdf_review_builder_ocr_invalid" });
});
