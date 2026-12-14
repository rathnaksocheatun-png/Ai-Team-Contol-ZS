import test from "node:test";
import assert from "node:assert/strict";
import { normalizeOfficePackageManifest, validateOfficeSemanticObjectMap } from "./office-relationship-contract.mjs";

const base = () => ({
  sourceId: "deck-1", sourceType: "pptx",
  parts: [
    "[Content_Types].xml", "ppt/presentation.xml", "ppt/slides/slide1.xml",
    "ppt/notesSlides/notesSlide1.xml", "ppt/charts/chart1.xml",
    "ppt/media/image1.png", "ppt/slides/_rels/slide1.xml.rels"
  ],
  relationships: [
    { sourcePart: "ppt/presentation.xml", id: "rId1", type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide", targetMode: "Internal", target: "slides/slide1.xml" },
    { sourcePart: "ppt/slides/slide1.xml", id: "rId2", type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide", targetMode: "Internal", target: "../notesSlides/notesSlide1.xml" },
    { sourcePart: "ppt/slides/slide1.xml", id: "rId3", type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart", targetMode: "Internal", target: "../charts/chart1.xml" },
    { sourcePart: "ppt/slides/slide1.xml", id: "rId4", type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image", targetMode: "Internal", target: "../media/image1.png" }
  ]
});

test("maps internal slide, notes, chart and image relationships", () => {
  const manifest = normalizeOfficePackageManifest(base());
  assert.equal(manifest.status, "normalized_untrusted");
  assert.equal(manifest.readyForAdminReview, true);
  assert.deepEqual(manifest.countsByKind, { slide: 1, notesSlide: 1, chart: 1, image: 1 });
  assert.equal(manifest.relationships[1].targetPart, "ppt/notesSlides/notesSlide1.xml");
});

test("records external hyperlinks without fetching them", () => {
  const input = base();
  input.relationships.push({
    sourcePart: "ppt/slides/slide1.xml", id: "rId5",
    type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink",
    targetMode: "External", target: "https://example.invalid/"
  });
  const manifest = normalizeOfficePackageManifest(input);
  const external = manifest.relationships.at(-1);
  assert.equal(external.fetchAllowed, false);
  assert.equal(manifest.issues[0].code, "external_relationship_not_fetched");
});

test("flags dangling internal relationships and path traversal", () => {
  const input = base();
  input.relationships.push({
    sourcePart: "ppt/slides/slide1.xml", id: "rId6",
    type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart",
    targetMode: "Internal", target: "../charts/missing.xml"
  });
  const manifest = normalizeOfficePackageManifest(input);
  assert.equal(manifest.readyForAdminReview, false);
  assert.equal(manifest.issues.at(-1).code, "dangling_internal_relationship");
  const traversal = base();
  traversal.relationships.push({
    sourcePart: "ppt/slides/slide1.xml", id: "rId7",
    type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image",
    targetMode: "Internal", target: "../../../../outside.xml"
  });
  assert.throws(() => normalizeOfficePackageManifest(traversal), { code: "office_relationship_path_escape" });
});

test("rejects duplicate package parts, duplicate relationship IDs and malformed targets", () => {
  const duplicatePart = base(); duplicatePart.parts.push("ppt/slides/slide1.xml");
  assert.throws(() => normalizeOfficePackageManifest(duplicatePart), { code: "office_manifest_duplicate_part" });
  const duplicateRel = base(); duplicateRel.relationships.push({ ...duplicateRel.relationships[0] });
  assert.throws(() => normalizeOfficePackageManifest(duplicateRel), { code: "office_relationship_duplicate_id" });
  const malformed = base(); malformed.relationships[0].target = "https://evil.invalid/";
  assert.throws(() => normalizeOfficePackageManifest(malformed), { code: "office_relationship_target_invalid" });
});

test("validates semantic objects against mapped relationship IDs", () => {
  const manifest = normalizeOfficePackageManifest(base());
  const result = validateOfficeSemanticObjectMap(manifest, [
    { kind: "slide", sourcePart: "ppt/presentation.xml", relationshipId: "rId1" },
    { kind: "notes", sourcePart: "ppt/slides/slide1.xml", relationshipId: "rId2" },
    { kind: "chart", sourcePart: "ppt/slides/slide1.xml", relationshipId: "rId3" },
    { kind: "image", sourcePart: "ppt/slides/slide1.xml", relationshipId: "rId4" }
  ]);
  assert.equal(result.readyForAdminReview, true);
  assert.equal(result.objects.length, 4);
  const bad = validateOfficeSemanticObjectMap(manifest, [
    { kind: "chart", sourcePart: "ppt/slides/slide1.xml", relationshipId: "rId2" }
  ]);
  assert.equal(bad.readyForAdminReview, false);
});

test("supports DOCX package relationship manifests", () => {
  const manifest = normalizeOfficePackageManifest({
    sourceId: "word-1", sourceType: "docx",
    parts: ["word/document.xml", "word/styles.xml"],
    relationships: [{ sourcePart: "word/document.xml", id: "rStyles",
      type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles",
      targetMode: "Internal", target: "styles.xml" }]
  });
  assert.equal(manifest.readyForAdminReview, true);
  assert.equal(manifest.relationships[0].targetPart, "word/styles.xml");
});
