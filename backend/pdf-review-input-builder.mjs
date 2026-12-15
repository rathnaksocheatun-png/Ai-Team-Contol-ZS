import { createPdfContentReviewSnapshot } from "./pdf-content-review.mjs";

const MAX_PAGES = 500;
const MAX_RECORDS = 100_000;
const ID = /^[A-Za-z0-9_-]{1,128}$/;

export class PdfReviewInputBuilderError extends Error {
  constructor(code) { super(code); this.name = "PdfReviewInputBuilderError"; this.code = code; }
}
function fail(code) { throw new PdfReviewInputBuilderError(code); }
function isRecord(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }

/**
 * Combines already-normalized native parser and OCR adapter results into a
 * source-mapped review snapshot. It does not parse, render, OCR, or trust PDFs.
 */
export function buildPdfReviewInput({ sourceId, extraction, ocrResults = [] } = {}) {
  if (typeof sourceId !== "string" || !ID.test(sourceId) ||
      !isRecord(extraction) || extraction.schemaVersion !== 1 ||
      extraction.extractionStatus !== "normalized_untrusted" ||
      !Array.isArray(extraction.pages) || !Number.isSafeInteger(extraction.sourcePageCount) ||
      extraction.sourcePageCount < 1 || extraction.sourcePageCount > MAX_PAGES ||
      !Array.isArray(ocrResults)) fail("pdf_review_builder_input_invalid");

  const pageMap = new Map();
  for (const page of extraction.pages) {
    if (!isRecord(page) || !Number.isSafeInteger(page.pageNumber) ||
        page.pageNumber < 1 || page.pageNumber > extraction.sourcePageCount ||
        !Array.isArray(page.blocks)) fail("pdf_review_builder_page_invalid");
    if (pageMap.has(page.pageNumber)) fail("pdf_review_builder_duplicate_page");
    pageMap.set(page.pageNumber, page);
  }
  const records = [];
  const unsupported = [];
  const missingPages = [];
  for (let pageNumber = 1; pageNumber <= extraction.sourcePageCount; pageNumber++) {
    const page = pageMap.get(pageNumber);
    if (!page) { missingPages.push(pageNumber); continue; }
    page.blocks.forEach((block, blockIndex) => {
      if (!isRecord(block) || !["text", "table", "image"].includes(block.type)) fail("pdf_review_builder_block_invalid");
      if (block.type === "text") {
        if (typeof block.text !== "string" || !block.text.trim()) return;
        records.push({
          recordId: `p${pageNumber}-b${blockIndex}-native`,
          pageNumber, origin: "native_text",
          sourceLocation: { blockIndex }, text: block.text,
          confidence: block.confidence ?? null
        });
      } else if (block.type === "table") {
        if (!Array.isArray(block.rows)) fail("pdf_review_builder_table_invalid");
        block.rows.forEach((row, rowIndex) => row.forEach((cell, columnIndex) => {
          if (typeof cell !== "string") fail("pdf_review_builder_table_cell_invalid");
          if (!cell.trim()) return;
          records.push({
            recordId: `p${pageNumber}-b${blockIndex}-r${rowIndex}-c${columnIndex}`,
            pageNumber, origin: "native_text",
            sourceLocation: { blockIndex, rowIndex, columnIndex },
            text: cell, confidence: block.confidence ?? null
          });
        }));
      } else {
        unsupported.push(Object.freeze({ pageNumber, blockIndex, type: "image" }));
      }
    });
  }

  if (ocrResults.length > extraction.sourcePageCount) fail("pdf_review_builder_ocr_count_invalid");
  const ocrPages = new Set();
  for (const result of ocrResults) {
    if (!isRecord(result) || !Number.isSafeInteger(result.pageNumber) ||
        result.pageNumber < 1 || result.pageNumber > extraction.sourcePageCount ||
        result.status !== "ocr_untrusted" || !Array.isArray(result.blocks) ||
        ocrPages.has(result.pageNumber)) fail("pdf_review_builder_ocr_invalid");
    ocrPages.add(result.pageNumber);
    result.blocks.forEach((block, blockIndex) => {
      if (!isRecord(block) || block.type !== "text" || typeof block.text !== "string" ||
          typeof block.confidence !== "number" || !Number.isFinite(block.confidence) ||
          block.confidence < 0 || block.confidence > 1) fail("pdf_review_builder_ocr_block_invalid");
      if (!block.text.trim()) return;
      records.push({
        recordId: `p${result.pageNumber}-b${blockIndex}-ocr`,
        pageNumber: result.pageNumber, origin: "ocr_text",
        sourceLocation: { blockIndex }, text: block.text,
        confidence: block.confidence
      });
    });
  }
  if (!records.length || records.length > MAX_RECORDS) fail("pdf_review_builder_record_count_invalid");
  const snapshot = createPdfContentReviewSnapshot({
    sourceId, sourcePageCount: extraction.sourcePageCount, records
  });
  return Object.freeze({
    snapshot,
    coverage: Object.freeze({
      sourcePageCount: extraction.sourcePageCount,
      extractedPageCount: pageMap.size,
      missingPages: Object.freeze(missingPages),
      ocrPageCount: ocrPages.size,
      unsupportedObjects: Object.freeze(unsupported)
    }),
    readyForAdminReview: missingPages.length === 0 && unsupported.length === 0
  });
}
