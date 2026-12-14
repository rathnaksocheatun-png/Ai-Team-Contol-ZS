const FORMATS = new Set(["docx", "pptx"]);
const MAX_SLIDES_OR_SECTIONS = 500;
const MAX_BLOCKS_PER_UNIT = 500;
const MAX_RUNS_PER_BLOCK = 500;
const MAX_TEXT_PER_RUN = 20_000;
const MAX_TOTAL_TEXT = 2_000_000;
const MAX_TABLE_ROWS = 200;
const MAX_TABLE_COLUMNS = 50;
const ID = /^[A-Za-z0-9_-]{1,128}$/;

export class OfficeExtractionContractError extends Error {
  constructor(code) { super(code); this.name = "OfficeExtractionContractError"; this.code = code; }
}
function fail(code) { throw new OfficeExtractionContractError(code); }
function record(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }
function validId(value) { return typeof value === "string" && ID.test(value); }
function normalizeRuns(runs, addChars) {
  if (!Array.isArray(runs) || runs.length < 1 || runs.length > MAX_RUNS_PER_BLOCK) fail("office_runs_invalid");
  return runs.map(run => {
    if (!record(run) || typeof run.text !== "string" || run.text.length > MAX_TEXT_PER_RUN ||
        run.text.includes("\u0000")) fail("office_run_text_invalid");
    addChars(run.text.length);
    return run.text;
  }).join("");
}
function normalizeTable(rows, addChars) {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > MAX_TABLE_ROWS) fail("office_table_rows_invalid");
  let columns = null;
  return rows.map(row => {
    if (!Array.isArray(row) || row.length < 1 || row.length > MAX_TABLE_COLUMNS) fail("office_table_columns_invalid");
    if (columns === null) columns = row.length;
    if (row.length !== columns) fail("office_table_shape_invalid");
    return row.map(cell => {
      if (!Array.isArray(cell.runs)) fail("office_table_cell_invalid");
      return normalizeRuns(cell.runs, addChars);
    });
  });
}

/**
 * Normalizes a structured OOXML parser result into source-mapped evidence.
 * The parser must run in the isolated runtime; this module never opens ZIP/XML files.
 */
export function normalizeOfficeDocumentExtraction(input) {
  if (!record(input) || !validId(input.sourceId) || !FORMATS.has(input.sourceType) ||
      input.parserStatus !== "completed" || !Array.isArray(input.units) ||
      input.units.length < 1 || input.units.length > MAX_SLIDES_OR_SECTIONS) {
    fail("office_extraction_input_invalid");
  }
  let totalText = 0;
  const addChars = count => {
    totalText += count;
    if (totalText > MAX_TOTAL_TEXT) fail("office_total_text_limit_exceeded");
  };
  const records = [];
  const unsupportedObjects = [];
  const unitKinds = new Set();
  input.units.forEach((unit, unitIndex) => {
    if (!record(unit) || !Number.isSafeInteger(unit.unitNumber) || unit.unitNumber !== unitIndex + 1 ||
        !Array.isArray(unit.blocks) || unit.blocks.length > MAX_BLOCKS_PER_UNIT) {
      fail("office_unit_invalid");
    }
    const expectedKind = input.sourceType === "pptx" ? "slide" : "section";
    if (unit.kind !== expectedKind) fail("office_unit_kind_invalid");
    unitKinds.add(unit.kind);
    unit.blocks.forEach((block, blockIndex) => {
      if (!record(block) || !["paragraph", "table", "unsupported"].includes(block.type)) fail("office_block_invalid");
      if (block.type === "paragraph") {
        const text = normalizeRuns(block.runs, addChars);
        if (text.trim()) records.push(Object.freeze({
          recordId: `u${unit.unitNumber}-b${blockIndex}-paragraph`,
          unitNumber: unit.unitNumber,
          unitKind: expectedKind,
          origin: "native_text",
          sourceLocation: Object.freeze({ blockIndex, blockType: "paragraph" }),
          text
        }));
      } else if (block.type === "table") {
        const rows = normalizeTable(block.rows, addChars);
        rows.forEach((row, rowIndex) => row.forEach((text, columnIndex) => {
          if (text.trim()) records.push(Object.freeze({
            recordId: `u${unit.unitNumber}-b${blockIndex}-r${rowIndex}-c${columnIndex}`,
            unitNumber: unit.unitNumber,
            unitKind: expectedKind,
            origin: "native_text",
            sourceLocation: Object.freeze({ blockIndex, blockType: "table", rowIndex, columnIndex }),
            text
          }));
        }));
      } else {
        if (typeof block.objectType !== "string" || !/^[a-zA-Z0-9_-]{1,64}$/.test(block.objectType)) fail("office_unsupported_object_invalid");
        unsupportedObjects.push(Object.freeze({
          unitNumber: unit.unitNumber, blockIndex, objectType: block.objectType
        }));
      }
    });
  });
  if (!records.length) fail("office_extraction_no_text");
  return Object.freeze({
    schemaVersion: 1,
    sourceId: input.sourceId,
    sourceType: input.sourceType,
    extractionStatus: "normalized_untrusted",
    reviewStatus: "pending_admin_review",
    unitCount: input.units.length,
    recordCount: records.length,
    totalTextChars: totalText,
    records: Object.freeze(records),
    unsupportedObjects: Object.freeze(unsupportedObjects),
    readyForAdminReview: unsupportedObjects.length === 0
  });
}

/** Maps normalized Office records into the existing Admin-review evidence shape. */
export function buildOfficeAdminReviewInput(extraction) {
  if (!record(extraction) || extraction.schemaVersion !== 1 ||
      extraction.extractionStatus !== "normalized_untrusted" ||
      extraction.reviewStatus !== "pending_admin_review" || !Array.isArray(extraction.records)) {
    fail("office_review_input_invalid");
  }
  return Object.freeze({
    sourceId: extraction.sourceId,
    sourceType: extraction.sourceType,
    extractionStatus: "normalized_untrusted",
    reviewStatus: "pending_admin_review",
    evidenceRecords: Object.freeze(extraction.records.map(item => Object.freeze({
      recordId: item.recordId,
      pageOrSlide: item.unitNumber,
      sourceLocation: item.sourceLocation,
      text: item.text,
      confidence: null
    }))),
    unsupportedObjects: extraction.unsupportedObjects,
    readyForAdminReview: extraction.readyForAdminReview
  });
}
