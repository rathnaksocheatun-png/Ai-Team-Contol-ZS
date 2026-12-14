import { normalizePdfExtraction } from "./pdf-extraction-contract.mjs";
import { normalizePdfOcrResult, assessPdfPageForOcr } from "./pdf-ocr-policy.mjs";

const ID = /^[A-Za-z0-9_-]{1,128}$/;
const LANGUAGES = new Set(["khm", "eng"]);
const MAX_PAGE_IMAGE_BYTES = 15 * 1024 * 1024;

export class PdfParserAdapterContractError extends Error {
  constructor(code) { super(code); this.name = "PdfParserAdapterContractError"; this.code = code; }
}
function fail(code) { throw new PdfParserAdapterContractError(code); }
function isRecord(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }

export function createPdfParserAdapterRequest({ jobId, sourceId, quarantinedInputRef, pageLimit = 500 } = {}) {
  if (typeof jobId !== "string" || !ID.test(jobId) || typeof sourceId !== "string" || !ID.test(sourceId) ||
      typeof quarantinedInputRef !== "string" || !ID.test(quarantinedInputRef)) fail("pdf_parser_request_identity_invalid");
  if (!Number.isSafeInteger(pageLimit) || pageLimit < 1 || pageLimit > 500) fail("pdf_parser_request_page_limit_invalid");
  return Object.freeze({
    jobId, sourceId, quarantinedInputRef, pageLimit,
    requestedOperations: Object.freeze(["native_text", "tables", "page_metadata"]),
    forbiddenOperations: Object.freeze(["network_access", "javascript_execution", "embedded_file_execution", "external_link_fetch"]),
    outputContract: "pdf_extraction_contract_v1",
    status: "request_contract_only"
  });
}

/** Validates structured output from an independently isolated parser adapter. */
export function validatePdfParserAdapterResult(result, request) {
  if (!isRecord(request) || request.status !== "request_contract_only" ||
      !isRecord(result) || result.jobId !== request.jobId || result.sourceId !== request.sourceId ||
      result.status !== "completed") fail("pdf_parser_result_identity_or_status_invalid");
  if (result.pageCount > request.pageLimit) fail("pdf_parser_result_page_limit_exceeded");
  let extraction;
  try { extraction = normalizePdfExtraction(result.extraction); }
  catch (error) { fail(error?.code || "pdf_parser_extraction_invalid"); }
  if (extraction.sourcePageCount !== result.pageCount) fail("pdf_parser_page_count_mismatch");
  return Object.freeze({
    jobId: request.jobId,
    sourceId: request.sourceId,
    status: "normalized_untrusted",
    extraction
  });
}

export function createPdfOcrAdapterRequest({ jobId, sourceId, pageNumber, quarantinedPageImageRef, languages = ["khm", "eng"] } = {}) {
  if (typeof jobId !== "string" || !ID.test(jobId) || typeof sourceId !== "string" || !ID.test(sourceId) ||
      typeof quarantinedPageImageRef !== "string" || !ID.test(quarantinedPageImageRef) ||
      !Number.isSafeInteger(pageNumber) || pageNumber < 1 || pageNumber > 500) fail("pdf_ocr_request_invalid");
  if (!Array.isArray(languages) || languages.length < 1 || languages.some(language => !LANGUAGES.has(language)) ||
      new Set(languages).size !== languages.length) fail("pdf_ocr_request_languages_invalid");
  return Object.freeze({
    jobId, sourceId, pageNumber, quarantinedPageImageRef,
    languages: Object.freeze([...languages]),
    outputContract: "pdf_ocr_policy_v1",
    status: "request_contract_only"
  });
}

/** Validates one page's OCR response; OCR remains untrusted and requires human review. */
export function validatePdfOcrAdapterResult(result, request) {
  if (!isRecord(request) || request.status !== "request_contract_only" ||
      !isRecord(result) || result.jobId !== request.jobId || result.sourceId !== request.sourceId ||
      result.pageNumber !== request.pageNumber || result.status !== "completed") {
    fail("pdf_ocr_result_identity_or_status_invalid");
  }
  let normalized;
  try {
    normalized = normalizePdfOcrResult(result.ocr, {
      expectedPageNumber: request.pageNumber,
      allowedLanguages: request.languages
    });
  } catch (error) { fail(error?.code || "pdf_ocr_result_invalid"); }
  return Object.freeze({ jobId: request.jobId, sourceId: request.sourceId, ...normalized });
}

/** Chooses OCR candidates only; this function does not render pages or invoke OCR. */
export function planPdfOcrPages(extraction, { minUsefulChars = 40 } = {}) {
  if (!isRecord(extraction) || extraction.extractionStatus !== "normalized_untrusted" ||
      !Array.isArray(extraction.pages)) fail("pdf_ocr_planning_input_invalid");
  return Object.freeze(extraction.pages.map(page => {
    if (!isRecord(page) || !Number.isSafeInteger(page.pageNumber) || !Array.isArray(page.blocks)) {
      fail("pdf_ocr_planning_page_invalid");
    }
    const nativeText = page.blocks.filter(block => block?.type === "text").map(block => block.text).join("\n");
    const decision = assessPdfPageForOcr({ pageNumber: page.pageNumber, nativeText, minUsefulChars });
    return Object.freeze({ ...decision, action: decision.decision === "ocr_candidate" ? "request_page_render_then_ocr" : "use_native_text" });
  }));
}

export function validatePdfRenderedPageArtifact(artifact, { expectedPageNumber } = {}) {
  if (!isRecord(artifact) || !Number.isSafeInteger(expectedPageNumber) || expectedPageNumber < 1 ||
      artifact.pageNumber !== expectedPageNumber || typeof artifact.artifactRef !== "string" ||
      !ID.test(artifact.artifactRef) || !["image/png", "image/jpeg"].includes(artifact.mimeType) ||
      !Number.isSafeInteger(artifact.byteLength) || artifact.byteLength < 1 ||
      artifact.byteLength > MAX_PAGE_IMAGE_BYTES ||
      !Number.isSafeInteger(artifact.width) || artifact.width < 1 || artifact.width > 20_000 ||
      !Number.isSafeInteger(artifact.height) || artifact.height < 1 || artifact.height > 20_000) {
    fail("pdf_rendered_page_artifact_invalid");
  }
  return Object.freeze({
    pageNumber: expectedPageNumber,
    artifactRef: artifact.artifactRef,
    mimeType: artifact.mimeType,
    byteLength: artifact.byteLength,
    width: artifact.width,
    height: artifact.height,
    status: "quarantined_untrusted_artifact"
  });
}
