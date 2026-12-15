const MAX_BYTES = 5 * 1024 * 1024;
const MAX_RECORDS = 2000;
const MAX_RECORD_CHARS = 20000;
const MAX_TOTAL_CHARS = 2_000_000;
const TYPES = new Set(["txt", "md", "csv"]);
const ID = /^[A-Za-z0-9_-]{1,128}$/;

export class TextDocumentExtractionError extends Error {
  constructor(code) { super(code); this.name = "TextDocumentExtractionError"; this.code = code; }
}
function fail(code) { throw new TextDocumentExtractionError(code); }
function validId(value) { return typeof value === "string" && ID.test(value); }
function parseCsv(text) {
  const rows = [];
  let row = [], cell = "", quoted = false, afterQuote = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; }
        else { quoted = false; afterQuote = true; }
      } else cell += ch;
      continue;
    }
    if (afterQuote && ch !== "," && ch !== "\r" && ch !== "\n") fail("text_document_csv_quote_invalid");
    if (ch === '"' && cell.length === 0 && !afterQuote) quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; afterQuote = false; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = ""; afterQuote = false;
    } else cell += ch;
  }
  if (quoted) fail("text_document_csv_quote_unclosed");
  if (cell.length || row.length || afterQuote) { row.push(cell); rows.push(row); }
  if (rows.some(item => item.length !== rows[0].length)) fail("text_document_csv_row_width_mismatch");
  return rows;
}

/** Extracts bounded plain-text evidence only. Output is untrusted and requires Admin review. */
export function extractTextDocument(input, { sourceId, sourceType } = {}) {
  if (!(input instanceof Uint8Array)) fail("text_document_input_invalid");
  if (!validId(sourceId) || !TYPES.has(sourceType)) fail("text_document_source_invalid");
  if (input.byteLength < 1 || input.byteLength > MAX_BYTES) fail("text_document_size_invalid");
  let text;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(input); }
  catch { fail("text_document_utf8_invalid"); }
  if (text.includes("\u0000")) fail("text_document_nul_invalid");
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  let rawRecords;
  if (sourceType === "csv") {
    rawRecords = parseCsv(text).map((cells, index) => ({ sourceLocation: { rowNumber: index + 1 }, text: JSON.stringify(cells) }));
  } else {
    rawRecords = text.split(/\r\n|\n|\r/).map((line, index) => ({ line: index + 1, text: line })).filter(item => item.text.trim());
  }
  if (rawRecords.length < 1 || rawRecords.length > MAX_RECORDS) fail("text_document_record_count_invalid");
  let total = 0;
  const records = rawRecords.map((item, index) => {
    if (item.text.length > MAX_RECORD_CHARS) fail("text_document_record_too_large");
    total += item.text.length;
    if (total > MAX_TOTAL_CHARS) fail("text_document_total_text_limit_exceeded");
    return Object.freeze({
      recordId: `r${index + 1}`,
      pageOrSlide: 1,
      sourceLocation: Object.freeze(item.sourceLocation ?? { lineNumber: item.line }),
      text: item.text
    });
  });
  return Object.freeze({
    schemaVersion: 1,
    sourceId,
    sourceType,
    extractionStatus: "normalized_untrusted",
    reviewStatus: "pending_admin_review",
    recordCount: records.length,
    totalTextChars: total,
    records: Object.freeze(records)
  });
}

/** Releases only explicitly reviewed evidence; it does not approve learning-memory proposals. */
export function reviewTextDocumentExtraction(extraction, decisions, { actorRole, adminSubject, actorSubject } = {}) {
  if (actorRole !== "admin" || typeof adminSubject !== "string" || !adminSubject || actorSubject !== adminSubject) {
    fail("text_document_admin_required");
  }
  if (!extraction || extraction.schemaVersion !== 1 || extraction.extractionStatus !== "normalized_untrusted" ||
      extraction.reviewStatus !== "pending_admin_review" || !Array.isArray(extraction.records) ||
      !Array.isArray(decisions) || decisions.length !== extraction.records.length) fail("text_document_review_incomplete");
  const byId = new Map();
  for (const decision of decisions) {
    if (!decision || typeof decision !== "object" || typeof decision.recordId !== "string" || !ID.test(decision.recordId) ||
        byId.has(decision.recordId) || !["accepted", "edited", "rejected"].includes(decision.status)) {
      fail("text_document_review_decision_invalid");
    }
    byId.set(decision.recordId, decision);
  }
  if (byId.size !== extraction.records.length) fail("text_document_review_incomplete");
  const evidenceRecords = [];
  for (const record of extraction.records) {
    const decision = byId.get(record.recordId);
    if (!decision) fail("text_document_review_incomplete");
    if (decision.status === "rejected") continue;
    const reviewedText = decision.status === "edited" ? decision.text : record.text;
    if (typeof reviewedText !== "string" || !reviewedText.trim() ||
        reviewedText.length > MAX_RECORD_CHARS || reviewedText.includes("\u0000")) fail("text_document_review_text_invalid");
    evidenceRecords.push(Object.freeze({
      recordId: record.recordId,
      pageOrSlide: record.pageOrSlide,
      text: reviewedText,
      confidence: 1
    }));
  }
  if (!evidenceRecords.length) fail("text_document_no_accepted_evidence");
  return Object.freeze({
    schemaVersion: 1,
    sourceId: extraction.sourceId,
    sourceType: extraction.sourceType,
    extractionStatus: "normalized_untrusted",
    reviewStatus: "review_complete",
    evidenceRecords: Object.freeze(evidenceRecords)
  });
}
