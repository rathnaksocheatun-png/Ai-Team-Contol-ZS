import test from "node:test";
import assert from "node:assert/strict";
import {
  createPdfParserAdapterRequest, validatePdfParserAdapterResult,
  createPdfOcrAdapterRequest, validatePdfOcrAdapterResult,
  planPdfOcrPages, validatePdfRenderedPageArtifact
} from "./pdf-parser-adapter-contract.mjs";

const parserRequest = () => createPdfParserAdapterRequest({ jobId: "job-1", sourceId: "pdf-1", quarantinedInputRef: "file-1", pageLimit: 2 });
const parserOutput = {
  jobId: "job-1", sourceId: "pdf-1", status: "completed", pageCount: 2,
  extraction: { sourcePageCount: 2, pages: [
    { pageNumber: 1, blocks: [{ type: "text", text: "Native page one" }] },
    { pageNumber: 2, blocks: [{ type: "text", text: "Native page two" }] }
  ] }
};

test("creates a least-privilege parser request with explicit forbidden operations", () => {
  const request = parserRequest();
  assert.equal(request.status, "request_contract_only");
  assert.ok(request.forbiddenOperations.includes("network_access"));
  assert.deepEqual(request.requestedOperations, ["native_text", "tables", "page_metadata"]);
});

test("validates parser response identity, page count and extraction schema", () => {
  const result = validatePdfParserAdapterResult(parserOutput, parserRequest());
  assert.equal(result.status, "normalized_untrusted");
  assert.equal(result.extraction.pages.length, 2);
  assert.throws(() => validatePdfParserAdapterResult({ ...parserOutput, pageCount: 3 }, parserRequest()), { code: "pdf_parser_result_page_limit_exceeded" });
  assert.throws(() => validatePdfParserAdapterResult({ ...parserOutput, sourceId: "other" }, parserRequest()), { code: "pdf_parser_result_identity_or_status_invalid" });
  assert.throws(() => validatePdfParserAdapterResult({ ...parserOutput, extraction: { pages: [] } }, parserRequest()), { code: "pdf_page_count_invalid" });
});

test("plans OCR only for pages with insufficient native text", () => {
  const plan = planPdfOcrPages({
    extractionStatus: "normalized_untrusted",
    pages: [
      { pageNumber: 1, blocks: [{ type: "text", text: "This page has enough native text for review and search." }] },
      { pageNumber: 2, blocks: [{ type: "text", text: "" }] }
    ]
  });
  assert.equal(plan[0].action, "use_native_text");
  assert.equal(plan[1].action, "request_page_render_then_ocr");
});

test("creates Khmer and English OCR requests and validates page-scoped output", () => {
  const request = createPdfOcrAdapterRequest({
    jobId: "ocr-1", sourceId: "pdf-1", pageNumber: 2, quarantinedPageImageRef: "page-image-2"
  });
  const result = validatePdfOcrAdapterResult({
    jobId: "ocr-1", sourceId: "pdf-1", pageNumber: 2, status: "completed",
    ocr: { pageNumber: 2, languages: ["khm", "eng"], blocks: [
      { text: "សួស្តី", confidence: 0.92, box: { x: 0, y: 0, width: 0.5, height: 0.1 } }
    ] }
  }, request);
  assert.equal(result.status, "ocr_untrusted");
  assert.equal(result.blocks[0].text, "សួស្តី");
  assert.throws(() => validatePdfOcrAdapterResult({
    jobId: "ocr-1", sourceId: "pdf-1", pageNumber: 1, status: "completed",
    ocr: { pageNumber: 1, languages: ["eng"], blocks: [] }
  }, request), { code: "pdf_ocr_result_identity_or_status_invalid" });
});

test("rejects OCR languages outside the Khmer and English allowlist", () => {
  assert.throws(() => createPdfOcrAdapterRequest({
    jobId: "j", sourceId: "s", pageNumber: 1, quarantinedPageImageRef: "img", languages: ["eng", "fra"]
  }), { code: "pdf_ocr_request_languages_invalid" });
});

test("validates rendered page artifact metadata without accepting raw URLs or bytes", () => {
  const result = validatePdfRenderedPageArtifact({
    pageNumber: 1, artifactRef: "render-1", mimeType: "image/png",
    byteLength: 4096, width: 1200, height: 1600
  }, { expectedPageNumber: 1 });
  assert.equal(result.status, "quarantined_untrusted_artifact");
  assert.throws(() => validatePdfRenderedPageArtifact({
    pageNumber: 1, artifactRef: "https://example.com/page.png", mimeType: "image/png",
    byteLength: 4096, width: 1200, height: 1600
  }, { expectedPageNumber: 1 }), { code: "pdf_rendered_page_artifact_invalid" });
});
