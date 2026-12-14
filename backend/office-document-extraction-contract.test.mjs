import test from "node:test";
import assert from "node:assert/strict";
import { normalizeOfficeDocumentExtraction, buildOfficeAdminReviewInput } from "./office-document-extraction-contract.mjs";

const run = text => ({ text });
const docx = () => ({
  sourceId: "word-1", sourceType: "docx", parserStatus: "completed",
  units: [{ unitNumber: 1, kind: "section", blocks: [
    { type: "paragraph", runs: [run("Heading "), run("and body text")] },
    { type: "table", rows: [[{ runs: [run("Name")] }, { runs: [run("Score")] }], [{ runs: [run("Team A")] }, { runs: [run("25")] }]] }
  ] }]
});
const pptx = () => ({
  sourceId: "slides-1", sourceType: "pptx", parserStatus: "completed",
  units: [
    { unitNumber: 1, kind: "slide", blocks: [{ type: "paragraph", runs: [run("Welcome"), run(" to the presentation")] }] },
    { unitNumber: 2, kind: "slide", blocks: [{ type: "paragraph", runs: [run("Summary")] }] }
  ]
});

test("normalizes DOCX paragraphs and table cells with source mapping", () => {
  const result = normalizeOfficeDocumentExtraction(docx());
  assert.equal(result.sourceType, "docx");
  assert.equal(result.records.length, 5);
  assert.equal(result.records[0].text, "Heading and body text");
  assert.deepEqual(result.records[2].sourceLocation, { blockIndex: 1, blockType: "table", rowIndex: 0, columnIndex: 0 });
  assert.equal(result.reviewStatus, "pending_admin_review");
});

test("normalizes PPTX slide text and retains slide ordering", () => {
  const result = normalizeOfficeDocumentExtraction(pptx());
  assert.equal(result.unitCount, 2);
  assert.equal(result.records[0].text, "Welcome to the presentation");
  assert.equal(result.records[1].unitNumber, 2);
});

test("does not silently discard unsupported charts, images or embedded objects", () => {
  const input = pptx();
  input.units[0].blocks.push({ type: "unsupported", objectType: "chart" });
  const result = normalizeOfficeDocumentExtraction(input);
  assert.equal(result.readyForAdminReview, false);
  assert.deepEqual(result.unsupportedObjects, [{ unitNumber: 1, blockIndex: 1, objectType: "chart" }]);
});

test("maps Office output to Admin review evidence without approving it", () => {
  const extraction = normalizeOfficeDocumentExtraction(docx());
  const review = buildOfficeAdminReviewInput(extraction);
  assert.equal(review.reviewStatus, "pending_admin_review");
  assert.equal(review.evidenceRecords[0].pageOrSlide, 1);
  assert.equal(review.evidenceRecords[0].confidence, null);
});

test("rejects malformed unit order, wrong format shape, invalid runs and table dimensions", () => {
  assert.throws(() => normalizeOfficeDocumentExtraction({ ...pptx(), units: [{ ...pptx().units[0], unitNumber: 2 }] }), { code: "office_unit_invalid" });
  assert.throws(() => normalizeOfficeDocumentExtraction({ ...pptx(), sourceType: "docx" }), { code: "office_unit_kind_invalid" });
  const badRun = docx(); badRun.units[0].blocks[0].runs = [{ text: "bad\u0000text" }];
  assert.throws(() => normalizeOfficeDocumentExtraction(badRun), { code: "office_run_text_invalid" });
  const badTable = docx(); badTable.units[0].blocks[1].rows[1].pop();
  assert.throws(() => normalizeOfficeDocumentExtraction(badTable), { code: "office_table_shape_invalid" });
});

test("rejects excessive units, blocks and aggregate text", () => {
  assert.throws(() => normalizeOfficeDocumentExtraction({ ...pptx(), units: Array(501).fill(pptx().units[0]).map((u,i)=>({...u,unitNumber:i+1})) }), { code: "office_extraction_input_invalid" });
  const huge = pptx(); huge.units[0].blocks[0].runs = [{ text: "x".repeat(20001) }];
  assert.throws(() => normalizeOfficeDocumentExtraction(huge), { code: "office_run_text_invalid" });
});
