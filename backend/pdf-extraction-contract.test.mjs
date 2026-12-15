import test from "node:test";
import assert from "node:assert/strict";
import { normalizePdfExtraction, PdfExtractionContractError } from "./pdf-extraction-contract.mjs";

const sample = () => ({
  sourcePageCount: 2,
  pages: [
    { pageNumber: 1, blocks: [
      { type: "text", role: "heading", text: "Lesson title", confidence: 0.99 },
      { type: "table", rows: [["Name", "Score"], ["A", "10"]], confidence: 0.9 },
      { type: "image", imageId: "img_1", mimeType: "image/png", width: 640, height: 480, altText: "Diagram" }
    ] },
    { pageNumber: 2, blocks: [{ type: "text", role: "paragraph", text: "Page two." }] }
  ]
});

test("normalizes page-linked text, tables, and image metadata", () => {
  const result = normalizePdfExtraction(sample());
  assert.equal(result.schemaVersion, 1);
  assert.equal(result.extractionStatus, "normalized_untrusted");
  assert.equal(result.pages[0].pageNumber, 1);
  assert.equal(result.pages[0].blocks[1].rows[1][1], "10");
  assert.equal(result.pages[0].blocks[2].imageId, "img_1");
  assert.equal(result.totalTextChars, "Lesson title".length + "Name".length + "Score".length + 1 + 2 + "Page two.".length);
  assert.equal(Object.isFrozen(result.pages[0].blocks[0]), true);
});

test("rejects missing pages, duplicate or out-of-order pages, and too many blocks", () => {
  assert.throws(() => normalizePdfExtraction({}), /pdf_extraction_shape_invalid/);
  const duplicate = sample(); duplicate.pages[1].pageNumber = 1;
  assert.throws(() => normalizePdfExtraction(duplicate), /pdf_page_order_invalid/);
  const tooMany = sample(); tooMany.pages[0].blocks = Array.from({ length: 201 }, () => ({ type: "text", text: "x" }));
  assert.throws(() => normalizePdfExtraction(tooMany), /pdf_block_count_invalid/);
});

test("rejects malformed text, confidence, and oversized extraction", () => {
  const badText = sample(); badText.pages[0].blocks[0].text = 4;
  assert.throws(() => normalizePdfExtraction(badText), /pdf_text_invalid/);
  const badConfidence = sample(); badConfidence.pages[0].blocks[0].confidence = 1.1;
  assert.throws(() => normalizePdfExtraction(badConfidence), /pdf_confidence_invalid/);
  const tooMuch = { pages: [{ pageNumber: 1, blocks: [{ type: "text", text: "x".repeat(20_000) }] }] };
  for (let i = 2; i <= 101; i++) tooMuch.pages.push({ pageNumber: i, blocks: [{ type: "text", text: "x".repeat(20_000) }] });
  assert.throws(() => normalizePdfExtraction(tooMuch), /pdf_total_text_limit_exceeded/);
});

test("rejects ragged or oversized tables", () => {
  const ragged = sample(); ragged.pages[0].blocks[1].rows.push(["only one"]);
  assert.throws(() => normalizePdfExtraction(ragged), /pdf_table_shape_invalid/);
  const large = sample(); large.pages[0].blocks[1].rows = Array.from({ length: 101 }, () => ["x"]);
  assert.throws(() => normalizePdfExtraction(large), /pdf_table_rows_invalid/);
});

test("accepts only safe image metadata, never raw bytes or URLs", () => {
  const badMime = sample(); badMime.pages[0].blocks[2].mimeType = "image/svg+xml";
  assert.throws(() => normalizePdfExtraction(badMime), /pdf_image_mime_invalid/);
  const badId = sample(); badId.pages[0].blocks[2].imageId = "../remote";
  assert.throws(() => normalizePdfExtraction(badId), /pdf_image_id_invalid/);
  const badSize = sample(); badSize.pages[0].blocks[2].width = 50_000;
  assert.throws(() => normalizePdfExtraction(badSize), /pdf_image_dimensions_invalid/);
});

test("does not mark extracted content as trusted or complete", () => {
  const result = normalizePdfExtraction(sample());
  assert.equal(result.extractionStatus, "normalized_untrusted");
  assert.equal("trusted" in result, false);
  assert.equal("complete" in result, false);
  assert.throws(() => normalizePdfExtraction({ pages: [], rawPdfBytes: new Uint8Array() }), /pdf_page_count_invalid/);
});

test("rejects invalid source page counts", () => {
  const value = sample(); value.sourcePageCount = 1;
  assert.throws(() => normalizePdfExtraction(value), /pdf_source_page_count_invalid/);
});
