const MAX_PAGES = 500;
const MAX_OCR_BLOCKS = 200;
const MAX_OCR_TEXT_CHARS = 20_000;
const MAX_PAGE_TEXT_CHARS = 100_000;
const SUPPORTED_OCR_LANGUAGES = new Set(["khm", "eng"]);

export class PdfOcrPolicyError extends Error {
  constructor(code) {
    super(code);
    this.name = "PdfOcrPolicyError";
    this.code = code;
  }
}
function fail(code) { throw new PdfOcrPolicyError(code); }
function isRecord(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }

/**
 * Heuristic only: decides whether a page should be considered for OCR.
 * It does not run OCR or prove that native text is complete or correct.
 */
export function assessPdfPageForOcr({ pageNumber, nativeText, minUsefulChars = 40 }) {
  if (!Number.isSafeInteger(pageNumber) || pageNumber < 1 || pageNumber > MAX_PAGES) fail("pdf_ocr_page_number_invalid");
  if (typeof nativeText !== "string" || nativeText.length > MAX_PAGE_TEXT_CHARS || nativeText.includes("\u0000")) {
    fail("pdf_ocr_native_text_invalid");
  }
  if (!Number.isSafeInteger(minUsefulChars) || minUsefulChars < 1 || minUsefulChars > 500) fail("pdf_ocr_threshold_invalid");
  const trimmed = nativeText.trim();
  const usefulChars = [...trimmed].filter(char => !/\s/u.test(char)).length;
  const replacementChars = [...trimmed].filter(char => char === "\uFFFD").length;
  const replacementRatio = trimmed.length ? replacementChars / [...trimmed].length : 0;
  const reasons = [];
  if (usefulChars < minUsefulChars) reasons.push("insufficient_native_text");
  if (replacementRatio > 0.02) reasons.push("replacement_character_ratio_high");
  return Object.freeze({
    pageNumber,
    decision: reasons.length ? "ocr_candidate" : "native_text_candidate",
    reasons: Object.freeze(reasons),
    usefulChars,
    replacementRatio
  });
}

/**
 * Validates the bounded response shape expected from an isolated OCR adapter.
 * It does not execute an OCR engine or verify that recognized words are correct.
 */
export function normalizePdfOcrResult(input, { expectedPageNumber, allowedLanguages = ["khm", "eng"] } = {}) {
  if (!isRecord(input) || !Number.isSafeInteger(expectedPageNumber) || expectedPageNumber < 1 || expectedPageNumber > MAX_PAGES) {
    fail("pdf_ocr_result_shape_invalid");
  }
  if (input.pageNumber !== expectedPageNumber) fail("pdf_ocr_page_mismatch");
  if (!Array.isArray(allowedLanguages) || allowedLanguages.length < 1 ||
      allowedLanguages.some(language => !SUPPORTED_OCR_LANGUAGES.has(language))) fail("pdf_ocr_languages_invalid");
  if (!Array.isArray(input.languages) || input.languages.length < 1 ||
      input.languages.some(language => !allowedLanguages.includes(language)) ||
      new Set(input.languages).size !== input.languages.length) fail("pdf_ocr_languages_invalid");
  if (!Array.isArray(input.blocks) || input.blocks.length > MAX_OCR_BLOCKS) fail("pdf_ocr_blocks_invalid");

  const blocks = input.blocks.map(block => {
    if (!isRecord(block) || typeof block.text !== "string" ||
        block.text.length > MAX_OCR_TEXT_CHARS || block.text.includes("\u0000")) fail("pdf_ocr_text_invalid");
    if (typeof block.confidence !== "number" || !Number.isFinite(block.confidence) ||
        block.confidence < 0 || block.confidence > 1) fail("pdf_ocr_confidence_invalid");
    const box = block.box;
    if (!isRecord(box) || ["x", "y", "width", "height"].some(key =>
      typeof box[key] !== "number" || !Number.isFinite(box[key]) || box[key] < 0 || box[key] > 1) ||
      box.x + box.width > 1.000001 || box.y + box.height > 1.000001) fail("pdf_ocr_box_invalid");
    return Object.freeze({
      type: "text",
      role: "unknown",
      text: block.text,
      confidence: block.confidence,
      box: Object.freeze({ x: box.x, y: box.y, width: box.width, height: box.height })
    });
  });

  return Object.freeze({
    pageNumber: expectedPageNumber,
    languages: Object.freeze([...input.languages]),
    status: "ocr_untrusted",
    blocks: Object.freeze(blocks)
  });
}
