import test from "node:test";
import assert from "node:assert/strict";
import { assessPdfPageForOcr, normalizePdfOcrResult, PdfOcrPolicyError } from "./pdf-ocr-policy.mjs";

const ocrResult = () => ({
  pageNumber: 3,
  languages: ["khm", "eng"],
  blocks: [
    { text: "សួស្តី", confidence: 0.96, box: { x: 0.1, y: 0.2, width: 0.4, height: 0.1 } },
    { text: "Hello", confidence: 0.91, box: { x: 0.1, y: 0.4, width: 0.3, height: 0.1 } }
  ]
});

test("marks image-only or nearly empty pages as OCR candidates", () => {
  const result = assessPdfPageForOcr({ pageNumber: 1, nativeText: "   " });
  assert.equal(result.decision, "ocr_candidate");
  assert.deepEqual(result.reasons, ["insufficient_native_text"]);
});

test("keeps pages with sufficient native text out of the OCR queue", () => {
  const result = assessPdfPageForOcr({
    pageNumber: 2,
    nativeText: "This page contains sufficient selectable text for the native extraction path."
  });
  assert.equal(result.decision, "native_text_candidate");
  assert.equal(result.reasons.length, 0);
});

test("flags pages with many replacement characters", () => {
  const result = assessPdfPageForOcr({
    pageNumber: 4,
    nativeText: "recognized text " + "\uFFFD".repeat(8)
  });
  assert.ok(result.reasons.includes("replacement_character_ratio_high"));
});

test("rejects invalid page input and thresholds", () => {
  assert.throws(() => assessPdfPageForOcr({ pageNumber: 0, nativeText: "" }), /pdf_ocr_page_number_invalid/);
  assert.throws(() => assessPdfPageForOcr({ pageNumber: 1, nativeText: 10 }), /pdf_ocr_native_text_invalid/);
  assert.throws(() => assessPdfPageForOcr({ pageNumber: 1, nativeText: "", minUsefulChars: 0 }), /pdf_ocr_threshold_invalid/);
});

test("normalizes Khmer and English OCR output with page provenance", () => {
  const result = normalizePdfOcrResult(ocrResult(), { expectedPageNumber: 3 });
  assert.equal(result.pageNumber, 3);
  assert.deepEqual(result.languages, ["khm", "eng"]);
  assert.equal(result.status, "ocr_untrusted");
  assert.equal(result.blocks[0].text, "សួស្តី");
  assert.equal(result.blocks[0].confidence, 0.96);
  assert.equal(Object.isFrozen(result.blocks[0].box), true);
});

test("rejects page mismatch, unsupported languages, and malformed OCR confidence", () => {
  const wrongPage = ocrResult(); wrongPage.pageNumber = 4;
  assert.throws(() => normalizePdfOcrResult(wrongPage, { expectedPageNumber: 3 }), /pdf_ocr_page_mismatch/);
  const wrongLanguage = ocrResult(); wrongLanguage.languages = ["fra"];
  assert.throws(() => normalizePdfOcrResult(wrongLanguage, { expectedPageNumber: 3 }), /pdf_ocr_languages_invalid/);
  const badConfidence = ocrResult(); badConfidence.blocks[0].confidence = 101;
  assert.throws(() => normalizePdfOcrResult(badConfidence, { expectedPageNumber: 3 }), /pdf_ocr_confidence_invalid/);
});

test("rejects out-of-page bounding boxes and oversized OCR blocks", () => {
  const badBox = ocrResult(); badBox.blocks[0].box.x = 0.9;
  assert.throws(() => normalizePdfOcrResult(badBox, { expectedPageNumber: 3 }), /pdf_ocr_box_invalid/);
  const large = ocrResult(); large.blocks = Array.from({ length: 201 }, () => ({
    text: "x", confidence: 1, box: { x: 0, y: 0, width: 0.1, height: 0.1 }
  }));
  assert.throws(() => normalizePdfOcrResult(large, { expectedPageNumber: 3 }), /pdf_ocr_blocks_invalid/);
});

test("does not mark OCR output as trusted", () => {
  const result = normalizePdfOcrResult(ocrResult(), { expectedPageNumber: 3 });
  assert.equal(result.status, "ocr_untrusted");
  assert.equal("trusted" in result, false);
});
