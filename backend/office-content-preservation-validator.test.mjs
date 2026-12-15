import test from "node:test";
import assert from "node:assert/strict";
import { normalizeOfficePreservationInventory, validateOfficeContentPreservation } from "./office-content-preservation-validator.mjs";

const coverage = ["text", "tables", "slide_order", "notes", "charts", "hyperlinks", "media"];
const original = () => ({
  sourceId: "deck-1", sourceType: "pptx", coverage: [...coverage],
  units: [{ id: "slide-1", number: 1, kind: "slide" }, { id: "slide-2", number: 2, kind: "slide" }],
  elements: [
    { id: "title-1", kind: "text", unitNumber: 1, sourceLocation: { block: 0 }, content: { text: "Welcome", runs: ["Welcome"] } },
    { id: "table-1", kind: "table", unitNumber: 1, sourceLocation: { block: 1 }, content: { rows: [["Team", "Points"], ["A", 25]] } },
    { id: "notes-1", kind: "notes", unitNumber: 1, sourceLocation: { relationshipId: "rNotes" }, content: { text: "Speaker note" } },
    { id: "chart-1", kind: "chart", unitNumber: 2, sourceLocation: { relationshipId: "rChart" }, content: { series: [{ name: "Score", values: [25, 30] }] } },
    { id: "link-1", kind: "hyperlink", unitNumber: 2, sourceLocation: { relationshipId: "rLink" }, content: { target: "https://example.invalid", text: "Source" } },
    { id: "media-1", kind: "media", unitNumber: 2, sourceLocation: { relationshipId: "rImage" }, content: { digest: "sha256:abc", mimeType: "image/png" } }
  ]
});

test("allows visual-only redesign when every category and element is identical", () => {
  const before = original();
  const after = structuredClone(before);
  const result = validateOfficeContentPreservation(before, after);
  assert.equal(result.status, "preservation_verified");
  assert.equal(result.exportAllowed, true);
  assert.equal(result.summary.originalUnits, 2);
});

test("blocks export when text, numeric table values or chart data change", () => {
  const before = original();
  const after = structuredClone(before);
  after.elements[0].content.text = "Welcome!";
  after.elements[1].content.rows[1][1] = 26;
  after.elements[3].content.series[0].values[0] = 99;
  const result = validateOfficeContentPreservation(before, after);
  assert.equal(result.exportAllowed, false);
  assert.equal(result.issues.filter(issue => issue.code === "element_content_changed").length, 3);
});

test("blocks export when notes, hyperlinks or media are removed", () => {
  const before = original();
  const after = structuredClone(before);
  after.elements = after.elements.filter(item => !["notes-1", "link-1", "media-1"].includes(item.id));
  const result = validateOfficeContentPreservation(before, after);
  assert.equal(result.exportAllowed, false);
  assert.equal(result.issues.filter(issue => issue.code === "element_missing").length, 3);
});

test("blocks export when slide count or order changes", () => {
  const before = original();
  const after = structuredClone(before);
  after.units.reverse().forEach((unit, index) => { unit.number = index + 1; });
  const result = validateOfficeContentPreservation(before, after);
  assert.equal(result.exportAllowed, false);
  assert.ok(result.issues.some(issue => issue.code === "unit_count_or_order_changed"));
});

test("blocks export if parser cannot attest coverage of all required categories", () => {
  const before = original();
  const after = structuredClone(before);
  after.coverage = ["text", "tables", "slide_order"];
  const result = validateOfficeContentPreservation(before, after);
  assert.equal(result.exportAllowed, false);
  assert.ok(result.issues.some(issue => issue.code === "redesigned_coverage_missing" && issue.category === "charts"));
});

test("detects unexpected content and source mapping changes", () => {
  const before = original();
  const after = structuredClone(before);
  after.elements[0].sourceLocation.block = 5;
  after.elements.push({ id: "new-text", kind: "text", unitNumber: 2, sourceLocation: { block: 2 }, content: { text: "Invented" } });
  const result = validateOfficeContentPreservation(before, after);
  assert.ok(result.issues.some(issue => issue.code === "element_source_mapping_changed"));
  assert.ok(result.issues.some(issue => issue.code === "unexpected_element_added"));
});

test("rejects invalid identifiers, non-finite numbers and oversized inventory", () => {
  const invalidId = original(); invalidId.elements[0].id = "../bad";
  assert.throws(() => normalizeOfficePreservationInventory(invalidId), { code: "office_preservation_element_invalid" });
  const invalidNumber = original(); invalidNumber.elements[1].content.rows[1][1] = Infinity;
  assert.throws(() => normalizeOfficePreservationInventory(invalidNumber), { code: "office_preservation_number_invalid" });
  const invalidUnits = original(); invalidUnits.units = [];
  assert.throws(() => normalizeOfficePreservationInventory(invalidUnits), { code: "office_preservation_inventory_invalid" });
});
