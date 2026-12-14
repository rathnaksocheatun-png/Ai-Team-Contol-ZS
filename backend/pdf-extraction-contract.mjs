const MAX_PAGES = 500;
const MAX_BLOCKS_PER_PAGE = 200;
const MAX_TEXT_CHARS_PER_BLOCK = 20_000;
const MAX_TOTAL_TEXT_CHARS = 2_000_000;
const MAX_TABLE_ROWS = 100;
const MAX_TABLE_COLUMNS = 20;
const MAX_IMAGE_DIMENSION = 20_000;
const IMAGE_MIME_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/tiff"]);

export class PdfExtractionContractError extends Error {
  constructor(code) {
    super(code);
    this.name = "PdfExtractionContractError";
    this.code = code;
  }
}
function fail(code) { throw new PdfExtractionContractError(code); }
function isRecord(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }
function boundedText(value, code, max = MAX_TEXT_CHARS_PER_BLOCK) {
  if (typeof value !== "string" || value.length > max || value.includes("\u0000")) fail(code);
  return value;
}
function confidence(value, code) {
  if (value !== undefined && (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1)) fail(code);
  return value ?? null;
}

/**
 * Validates and normalizes output from a separately isolated PDF parser.
 * It does not parse PDFs, perform OCR, or make extracted content trustworthy.
 * Raw file bytes, data URLs, remote URLs, and executable content are never accepted.
 */
export function normalizePdfExtraction(input) {
  if (!isRecord(input) || !Array.isArray(input.pages)) fail("pdf_extraction_shape_invalid");
  if (input.pages.length < 1 || input.pages.length > MAX_PAGES) fail("pdf_page_count_invalid");

  let previousPageNumber = 0;
  let totalTextChars = 0;
  const pages = input.pages.map(page => {
    if (!isRecord(page) || !Number.isSafeInteger(page.pageNumber) ||
        page.pageNumber < 1 || page.pageNumber > MAX_PAGES ||
        page.pageNumber <= previousPageNumber) fail("pdf_page_order_invalid");
    previousPageNumber = page.pageNumber;
    if (!Array.isArray(page.blocks) || page.blocks.length > MAX_BLOCKS_PER_PAGE) fail("pdf_block_count_invalid");

    const blocks = page.blocks.map(block => {
      if (!isRecord(block) || !["text", "table", "image"].includes(block.type)) fail("pdf_block_type_invalid");
      const blockConfidence = confidence(block.confidence, "pdf_confidence_invalid");
      if (block.type === "text") {
        const text = boundedText(block.text, "pdf_text_invalid");
        totalTextChars += text.length;
        if (totalTextChars > MAX_TOTAL_TEXT_CHARS) fail("pdf_total_text_limit_exceeded");
        return Object.freeze({
          type: "text",
          role: ["heading", "paragraph", "caption", "unknown"].includes(block.role) ? block.role : "unknown",
          text,
          confidence: blockConfidence
        });
      }
      if (block.type === "table") {
        if (!Array.isArray(block.rows) || block.rows.length < 1 || block.rows.length > MAX_TABLE_ROWS) fail("pdf_table_rows_invalid");
        let columns = null;
        const rows = block.rows.map(row => {
          if (!Array.isArray(row) || row.length < 1 || row.length > MAX_TABLE_COLUMNS) fail("pdf_table_columns_invalid");
          if (columns === null) columns = row.length;
          if (row.length !== columns) fail("pdf_table_shape_invalid");
          return Object.freeze(row.map(cell => {
            const text = boundedText(cell, "pdf_table_cell_invalid", 4000);
            totalTextChars += text.length;
            if (totalTextChars > MAX_TOTAL_TEXT_CHARS) fail("pdf_total_text_limit_exceeded");
            return text;
          }));
        });
        return Object.freeze({ type: "table", rows: Object.freeze(rows), confidence: blockConfidence });
      }
      const mimeType = block.mimeType;
      if (!IMAGE_MIME_TYPES.has(mimeType)) fail("pdf_image_mime_invalid");
      for (const dimension of ["width", "height"]) {
        if (!Number.isSafeInteger(block[dimension]) || block[dimension] < 1 || block[dimension] > MAX_IMAGE_DIMENSION) {
          fail("pdf_image_dimensions_invalid");
        }
      }
      const imageId = boundedText(block.imageId, "pdf_image_id_invalid", 128);
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(imageId)) fail("pdf_image_id_invalid");
      const altText = block.altText === undefined ? "" : boundedText(block.altText, "pdf_image_alt_invalid", 1000);
      return Object.freeze({
        type: "image",
        imageId,
        mimeType,
        width: block.width,
        height: block.height,
        altText,
        confidence: blockConfidence
      });
    });
    return Object.freeze({ pageNumber: page.pageNumber, blocks: Object.freeze(blocks) });
  });

  return Object.freeze({
    schemaVersion: 1,
    extractionStatus: "normalized_untrusted",
    sourcePageCount: input.sourcePageCount === undefined ? pages.length :
      (Number.isSafeInteger(input.sourcePageCount) && input.sourcePageCount >= pages.length && input.sourcePageCount <= MAX_PAGES
        ? input.sourcePageCount : fail("pdf_source_page_count_invalid")),
    pages: Object.freeze(pages),
    totalTextChars
  });
}
