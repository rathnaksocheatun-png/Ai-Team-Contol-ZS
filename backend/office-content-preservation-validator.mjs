const REQUIRED_COVERAGE = Object.freeze(["text", "tables", "slide_order", "notes", "charts", "hyperlinks", "media"]);
const MAX_UNITS = 500;
const MAX_ELEMENTS = 100_000;
const MAX_JSON_CHARS = 2_000_000;
const ID = /^[A-Za-z0-9_-]{1,128}$/;
const KINDS = new Set(["text", "table", "chart", "notes", "hyperlink", "media"]);

export class OfficePreservationError extends Error {
  constructor(code) { super(code); this.name = "OfficePreservationError"; this.code = code; }
}
function fail(code) { throw new OfficePreservationError(code); }
function isRecord(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }

function normalizeJsonValue(value, depth = 0) {
  if (depth > 20) fail("office_preservation_value_too_deep");
  if (value === null || typeof value === "boolean" || typeof value === "number") {
    if (typeof value === "number" && !Number.isFinite(value)) fail("office_preservation_number_invalid");
    return value;
  }
  if (typeof value === "string") {
    if (value.length > 20_000 || value.includes("\u0000")) fail("office_preservation_text_invalid");
    return value;
  }
  if (Array.isArray(value)) {
    if (value.length > 10_000) fail("office_preservation_array_limit");
    return value.map(item => normalizeJsonValue(item, depth + 1));
  }
  if (isRecord(value)) {
    const keys = Object.keys(value).sort();
    if (keys.length > 500) fail("office_preservation_object_limit");
    const result = {};
    for (const key of keys) {
      if (key === "__proto__" || key === "constructor" || key === "prototype" ||
          key.length > 128 || key.includes("\u0000")) fail("office_preservation_key_invalid");
      result[key] = normalizeJsonValue(value[key], depth + 1);
    }
    return result;
  }
  fail("office_preservation_value_type_invalid");
}
function stableStringify(value) { return JSON.stringify(value); }

/**
 * Normalizes a parser-produced inventory of all preservation-sensitive objects.
 * The parser must independently extract every required category; missing coverage blocks export.
 */
export function normalizeOfficePreservationInventory(input) {
  if (!isRecord(input) || !ID.test(input.sourceId || "") ||
      !["docx", "pptx"].includes(input.sourceType) ||
      !Array.isArray(input.units) || input.units.length < 1 || input.units.length > MAX_UNITS ||
      !Array.isArray(input.elements) || input.elements.length > MAX_ELEMENTS ||
      !Array.isArray(input.coverage)) fail("office_preservation_inventory_invalid");
  const coverage = new Set(input.coverage);
  if ([...coverage].some(item => typeof item !== "string" || !REQUIRED_COVERAGE.includes(item))) {
    fail("office_preservation_coverage_invalid");
  }
  const units = input.units.map((unit, index) => {
    if (!isRecord(unit) || !ID.test(unit.id || "") || unit.number !== index + 1 || typeof unit.kind !== "string" ||
        !["slide", "section"].includes(unit.kind)) fail("office_preservation_unit_invalid");
    return Object.freeze({ id: unit.id, number: unit.number, kind: unit.kind });
  });
  if ((input.sourceType === "pptx" && units.some(unit => unit.kind !== "slide")) ||
      (input.sourceType === "docx" && units.some(unit => unit.kind !== "section"))) {
    fail("office_preservation_unit_kind_invalid");
  }
  const ids = new Set();
  let serializedChars = 0;
  const elements = input.elements.map(element => {
    if (!isRecord(element) || !ID.test(element.id || "") || ids.has(element.id) ||
        !KINDS.has(element.kind) || !Number.isSafeInteger(element.unitNumber) ||
        element.unitNumber < 1 || element.unitNumber > units.length ||
        !isRecord(element.sourceLocation) || !("content" in element)) {
      fail("office_preservation_element_invalid");
    }
    ids.add(element.id);
    const content = normalizeJsonValue(element.content);
    const canonicalContent = stableStringify(content);
    serializedChars += canonicalContent.length;
    if (serializedChars > MAX_JSON_CHARS) fail("office_preservation_total_limit");
    return Object.freeze({
      id: element.id,
      kind: element.kind,
      unitNumber: element.unitNumber,
      sourceLocation: Object.freeze(normalizeJsonValue(element.sourceLocation)),
      content
    });
  });
  const missingCoverage = REQUIRED_COVERAGE.filter(item => !coverage.has(item));
  return Object.freeze({
    schemaVersion: 1,
    sourceId: input.sourceId,
    sourceType: input.sourceType,
    status: "normalized_untrusted",
    units: Object.freeze(units),
    elements: Object.freeze(elements),
    coverage: Object.freeze([...coverage].sort()),
    missingCoverage: Object.freeze(missingCoverage),
    readyForComparison: missingCoverage.length === 0
  });
}

function elementKey(element) {
  return element.kind + "|" + element.id;
}

/** Compares original and redesigned parser inventories; any uncertainty blocks export. */
export function validateOfficeContentPreservation(originalInput, redesignedInput) {
  const original = normalizeOfficePreservationInventory(originalInput);
  const redesigned = normalizeOfficePreservationInventory(redesignedInput);
  if (original.sourceId !== redesigned.sourceId || original.sourceType !== redesigned.sourceType) {
    fail("office_preservation_source_mismatch");
  }
  const issues = [];
  if (original.missingCoverage.length) {
    issues.push(...original.missingCoverage.map(category => ({ code: "original_coverage_missing", category })));
  }
  if (redesigned.missingCoverage.length) {
    issues.push(...redesigned.missingCoverage.map(category => ({ code: "redesigned_coverage_missing", category })));
  }
  if (stableStringify(original.units) !== stableStringify(redesigned.units)) {
    issues.push({ code: "unit_count_or_order_changed" });
  }
  const originalMap = new Map(original.elements.map(element => [elementKey(element), element]));
  const redesignedMap = new Map(redesigned.elements.map(element => [elementKey(element), element]));
  for (const [key, before] of originalMap) {
    const after = redesignedMap.get(key);
    if (!after) {
      issues.push({ code: "element_missing", elementId: before.id, kind: before.kind });
      continue;
    }
    if (before.unitNumber !== after.unitNumber ||
        stableStringify(before.sourceLocation) !== stableStringify(after.sourceLocation)) {
      issues.push({ code: "element_source_mapping_changed", elementId: before.id, kind: before.kind });
    }
    if (stableStringify(before.content) !== stableStringify(after.content)) {
      issues.push({ code: "element_content_changed", elementId: before.id, kind: before.kind });
    }
  }
  for (const [key, after] of redesignedMap) {
    if (!originalMap.has(key)) issues.push({ code: "unexpected_element_added", elementId: after.id, kind: after.kind });
  }
  const categorySummary = Object.fromEntries([...KINDS].map(kind => {
    const before = original.elements.filter(item => item.kind === kind).length;
    const after = redesigned.elements.filter(item => item.kind === kind).length;
    return [kind, Object.freeze({ original: before, redesigned: after, preserved: before === after })];
  }));
  const passed = issues.length === 0 && original.readyForComparison && redesigned.readyForComparison;
  return Object.freeze({
    sourceId: original.sourceId,
    sourceType: original.sourceType,
    status: passed ? "preservation_verified" : "export_blocked",
    exportAllowed: passed,
    summary: Object.freeze({
      originalUnits: original.units.length,
      redesignedUnits: redesigned.units.length,
      originalElements: original.elements.length,
      redesignedElements: redesigned.elements.length,
      categories: Object.freeze(categorySummary)
    }),
    issues: Object.freeze(issues)
  });
}
