const ID = /^[A-Za-z_][A-Za-z0-9_.-]{0,127}$/;
const MAX_PARTS = 5000;
const MAX_RELATIONSHIPS = 20000;
const MAX_TARGET = 1024;
const ALLOWED_REL_TYPES = new Set([
  "officeDocument", "worksheet", "slide", "slideLayout", "slideMaster",
  "notesSlide", "notesMaster", "chart", "image", "hyperlink",
  "styles", "theme", "numbering", "fontTable", "comments",
  "footnotes", "endnotes", "header", "footer", "oleObject",
  "package", "customXml", "other"
]);

export class OfficeRelationshipError extends Error {
  constructor(code) { super(code); this.name = "OfficeRelationshipError"; this.code = code; }
}
function fail(code) { throw new OfficeRelationshipError(code); }
function isRecord(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }
function safePartName(name) {
  if (typeof name !== "string" || !name || name.length > MAX_TARGET ||
      name.startsWith("/") || name.includes("\\") || name.includes("\0") ||
      /^[a-z][a-z0-9+.-]*:/i.test(name) ||
      name.split("/").some(segment => segment === ".." || segment === "." || segment === "")) {
    fail("office_part_path_invalid");
  }
  return name;
}
function resolveTarget(sourcePart, target) {
  if (typeof target !== "string" || !target || target.length > MAX_TARGET ||
      target.startsWith("/") || target.includes("\\") || target.includes("\0") ||
      /^[a-z][a-z0-9+.-]*:/i.test(target)) fail("office_relationship_target_invalid");
  const base = sourcePart.includes("/") ? sourcePart.slice(0, sourcePart.lastIndexOf("/") + 1) : "";
  const stack = base.split("/").filter(Boolean);
  for (const segment of target.split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") {
      if (!stack.length) fail("office_relationship_path_escape");
      stack.pop();
    } else stack.push(segment);
  }
  if (!stack.length) fail("office_relationship_target_invalid");
  return stack.join("/");
}
function relationshipKind(type) {
  if (typeof type !== "string" || !type || type.length > 512) fail("office_relationship_type_invalid");
  const tail = type.slice(type.lastIndexOf("/") + 1);
  return ALLOWED_REL_TYPES.has(tail) ? tail : "other";
}

/**
 * Validates a normalized OOXML package manifest emitted by an isolated parser.
 * No ZIP/XML bytes are read here; external targets are recorded, never fetched.
 */
export function normalizeOfficePackageManifest(input) {
  if (!isRecord(input) || !["docx", "pptx"].includes(input.sourceType) ||
      typeof input.sourceId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(input.sourceId) ||
      !Array.isArray(input.parts) || input.parts.length < 1 || input.parts.length > MAX_PARTS ||
      !Array.isArray(input.relationships) || input.relationships.length > MAX_RELATIONSHIPS) {
    fail("office_manifest_input_invalid");
  }
  const parts = new Set();
  for (const part of input.parts) {
    const name = safePartName(part);
    if (parts.has(name)) fail("office_manifest_duplicate_part");
    parts.add(name);
  }
  const relationshipIds = new Set();
  const normalized = [];
  const issues = [];
  for (const rel of input.relationships) {
    if (!isRecord(rel) || !parts.has(rel.sourcePart) || typeof rel.id !== "string" ||
        !ID.test(rel.id) || typeof rel.targetMode !== "string" ||
        !["Internal", "External"].includes(rel.targetMode)) fail("office_relationship_invalid");
    const compound = rel.sourcePart + "#" + rel.id;
    if (relationshipIds.has(compound)) fail("office_relationship_duplicate_id");
    relationshipIds.add(compound);
    const kind = relationshipKind(rel.type);
    if (rel.targetMode === "External") {
      if (typeof rel.target !== "string" || !rel.target || rel.target.length > MAX_TARGET) fail("office_external_target_invalid");
      normalized.push(Object.freeze({
        sourcePart: rel.sourcePart, id: rel.id, kind,
        targetMode: "External", target: rel.target,
        fetchAllowed: false, reviewRequired: true
      }));
      issues.push(Object.freeze({ code: "external_relationship_not_fetched", sourcePart: rel.sourcePart, relationshipId: rel.id }));
      continue;
    }
    const targetPart = resolveTarget(rel.sourcePart, rel.target);
    const exists = parts.has(targetPart);
    normalized.push(Object.freeze({
      sourcePart: rel.sourcePart, id: rel.id, kind,
      targetMode: "Internal", targetPart,
      resolved: exists, fetchAllowed: false
    }));
    if (!exists) issues.push(Object.freeze({
      code: "dangling_internal_relationship", sourcePart: rel.sourcePart,
      relationshipId: rel.id, targetPart
    }));
  }
  const byKind = {};
  for (const rel of normalized) byKind[rel.kind] = (byKind[rel.kind] || 0) + 1;
  return Object.freeze({
    schemaVersion: 1,
    sourceId: input.sourceId,
    sourceType: input.sourceType,
    status: "normalized_untrusted",
    partCount: parts.size,
    relationshipCount: normalized.length,
    relationships: Object.freeze(normalized),
    countsByKind: Object.freeze(byKind),
    issues: Object.freeze(issues),
    readyForAdminReview: issues.length === 0
  });
}

/** Checks that parser-reported semantic objects are backed by mapped package parts. */
export function validateOfficeSemanticObjectMap(manifest, objects) {
  if (!isRecord(manifest) || manifest.status !== "normalized_untrusted" ||
      !Array.isArray(manifest.relationships) || !Array.isArray(objects) || objects.length > MAX_RELATIONSHIPS) {
    fail("office_semantic_map_input_invalid");
  }
  const relationships = new Map(manifest.relationships.map(rel => [rel.sourcePart + "#" + rel.id, rel]));
  const results = objects.map(object => {
    if (!isRecord(object) || !["slide", "notes", "chart", "image", "hyperlink", "comment"].includes(object.kind) ||
        typeof object.sourcePart !== "string" || typeof object.relationshipId !== "string") {
      fail("office_semantic_object_invalid");
    }
    const rel = relationships.get(object.sourcePart + "#" + object.relationshipId);
    const expectedKind = object.kind === "notes" ? "notesSlide" : object.kind;
    const valid = Boolean(rel && (rel.kind === expectedKind || rel.kind === "other") &&
      (rel.targetMode === "External" ? object.kind === "hyperlink" : rel.resolved === true));
    return Object.freeze({
      kind: object.kind, sourcePart: object.sourcePart,
      relationshipId: object.relationshipId, mapped: valid,
      external: rel?.targetMode === "External",
      issue: valid ? null : "semantic_object_relationship_unresolved"
    });
  });
  return Object.freeze({
    status: "normalized_untrusted",
    objects: Object.freeze(results),
    readyForAdminReview: results.every(item => item.mapped) && manifest.issues.length === 0
  });
}
