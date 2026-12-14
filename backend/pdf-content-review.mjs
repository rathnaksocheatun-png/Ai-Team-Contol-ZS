const MAX_RECORDS = 100_000;
const MAX_TEXT_PER_RECORD = 20_000;
const MAX_TOTAL_TEXT = 2_000_000;
const LOW_CONFIDENCE_THRESHOLD = 0.85;
const ORIGINS = new Set(["native_text", "ocr_text"]);
const REVIEW_STATUSES = new Set(["accepted", "edited", "rejected"]);

export class PdfContentReviewError extends Error {
  constructor(code) {
    super(code);
    this.name = "PdfContentReviewError";
    this.code = code;
  }
}
function fail(code) { throw new PdfContentReviewError(code); }
function isRecord(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }
function validId(value) { return typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value); }
function validText(value, code) {
  if (typeof value !== "string" || value.length > MAX_TEXT_PER_RECORD || value.includes("\u0000")) fail(code);
  return value;
}

/**
 * Creates an immutable review snapshot from source-mapped native/OCR text.
 * Source text is retained separately and is never overwritten by user edits.
 */
export function createPdfContentReviewSnapshot(input) {
  if (!isRecord(input) || !validId(input.sourceId) ||
      !Number.isSafeInteger(input.sourcePageCount) || input.sourcePageCount < 1 || input.sourcePageCount > 500 ||
      !Array.isArray(input.records) || input.records.length < 1 || input.records.length > MAX_RECORDS) {
    fail("pdf_review_input_invalid");
  }
  const ids = new Set();
  let totalText = 0;
  let previousPage = 0;
  const records = input.records.map(record => {
    if (!isRecord(record) || !validId(record.recordId) || ids.has(record.recordId)) fail("pdf_review_record_id_invalid");
    ids.add(record.recordId);
    if (!Number.isSafeInteger(record.pageNumber) || record.pageNumber < 1 ||
        record.pageNumber > input.sourcePageCount || record.pageNumber < previousPage) fail("pdf_review_page_mapping_invalid");
    previousPage = record.pageNumber;
    if (!ORIGINS.has(record.origin)) fail("pdf_review_origin_invalid");
    const originalText = validText(record.text, "pdf_review_text_invalid");
    if (!originalText.trim()) fail("pdf_review_text_empty");
    totalText += originalText.length;
    if (totalText > MAX_TOTAL_TEXT) fail("pdf_review_total_text_limit_exceeded");
    if (record.confidence !== null && record.confidence !== undefined &&
        (typeof record.confidence !== "number" || !Number.isFinite(record.confidence) ||
         record.confidence < 0 || record.confidence > 1)) fail("pdf_review_confidence_invalid");
    if (!isRecord(record.sourceLocation) || !Number.isSafeInteger(record.sourceLocation.blockIndex) ||
        record.sourceLocation.blockIndex < 0) fail("pdf_review_source_location_invalid");
    const sourceLocation = { blockIndex: record.sourceLocation.blockIndex };
    if (record.sourceLocation.rowIndex !== undefined || record.sourceLocation.columnIndex !== undefined) {
      if (!Number.isSafeInteger(record.sourceLocation.rowIndex) || record.sourceLocation.rowIndex < 0 ||
          !Number.isSafeInteger(record.sourceLocation.columnIndex) || record.sourceLocation.columnIndex < 0) {
        fail("pdf_review_table_location_invalid");
      }
      sourceLocation.rowIndex = record.sourceLocation.rowIndex;
      sourceLocation.columnIndex = record.sourceLocation.columnIndex;
    }
    const confidence = record.confidence ?? null;
    return Object.freeze({
      recordId: record.recordId,
      pageNumber: record.pageNumber,
      origin: record.origin,
      sourceLocation: Object.freeze(sourceLocation),
      originalText,
      confidence,
      confidenceBand: confidence === null ? "unknown" :
        confidence < LOW_CONFIDENCE_THRESHOLD ? "low" : "high",
      reviewStatus: "pending",
      reviewedText: null
    });
  });
  return Object.freeze({
    schemaVersion: 1,
    sourceId: input.sourceId,
    sourcePageCount: input.sourcePageCount,
    totalRecords: records.length,
    reviewStatus: "pending",
    records: Object.freeze(records)
  });
}

/**
 * Applies an explicit user decision without mutating the source snapshot.
 * Every record must receive a decision before the content can be released to AI.
 */
export function applyPdfContentReviewDecisions(snapshot, decisions) {
  if (!isRecord(snapshot) || snapshot.schemaVersion !== 1 || !Array.isArray(snapshot.records) ||
      !Array.isArray(decisions) || decisions.length !== snapshot.records.length) fail("pdf_review_decisions_incomplete");
  const byId = new Map();
  for (const decision of decisions) {
    if (!isRecord(decision) || !validId(decision.recordId) || byId.has(decision.recordId) ||
        !REVIEW_STATUSES.has(decision.status)) fail("pdf_review_decision_invalid");
    byId.set(decision.recordId, decision);
  }
  if (byId.size !== snapshot.records.length) fail("pdf_review_decisions_incomplete");
  const reviewedRecords = snapshot.records.map(record => {
    const decision = byId.get(record.recordId);
    if (!decision) fail("pdf_review_decisions_incomplete");
    if (record.confidenceBand === "low" && decision.confirmedLowConfidence !== true) {
      fail("pdf_review_low_confidence_confirmation_required");
    }
    if (decision.status === "edited") {
      const reviewedText = validText(decision.reviewedText, "pdf_review_edited_text_invalid");
      if (!reviewedText.trim()) fail("pdf_review_edited_text_empty");
      return Object.freeze({ ...record, reviewStatus: "edited", reviewedText });
    }
    if (decision.status === "accepted") {
      if (decision.reviewedText !== undefined && decision.reviewedText !== null) fail("pdf_review_unexpected_edited_text");
      return Object.freeze({ ...record, reviewStatus: "accepted", reviewedText: record.originalText });
    }
    if (decision.reviewedText !== undefined && decision.reviewedText !== null) fail("pdf_review_unexpected_edited_text");
    return Object.freeze({ ...record, reviewStatus: "rejected", reviewedText: null });
  });
  const ready = reviewedRecords.every(record => record.reviewStatus !== "pending");
  return Object.freeze({
    schemaVersion: 1,
    sourceId: snapshot.sourceId,
    sourcePageCount: snapshot.sourcePageCount,
    reviewStatus: ready ? "review_complete" : "pending",
    records: Object.freeze(reviewedRecords)
  });
}

/** Produces only explicitly accepted/edited text; rejected source records remain in the audit result. */
export function buildReviewedPdfAiInput(reviewedSnapshot) {
  if (!isRecord(reviewedSnapshot) || reviewedSnapshot.reviewStatus !== "review_complete" ||
      !Array.isArray(reviewedSnapshot.records) ||
      reviewedSnapshot.records.some(record => !REVIEW_STATUSES.has(record.reviewStatus))) {
    fail("pdf_review_not_complete");
  }
  const included = reviewedSnapshot.records
    .filter(record => record.reviewStatus === "accepted" || record.reviewStatus === "edited")
    .map(record => Object.freeze({
      recordId: record.recordId,
      pageNumber: record.pageNumber,
      origin: record.origin,
      sourceLocation: record.sourceLocation,
      text: record.reviewedText
    }));
  return Object.freeze({
    sourceId: reviewedSnapshot.sourceId,
    sourcePageCount: reviewedSnapshot.sourcePageCount,
    contentStatus: "user_reviewed",
    records: Object.freeze(included)
  });
}
