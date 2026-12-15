import test from "node:test";
import assert from "node:assert/strict";
import { extractTextDocument, reviewTextDocumentExtraction } from "./text-document-extractor.mjs";

const admin = { actorRole: "admin", adminSubject: "admin-1", actorSubject: "admin-1" };
const bytes = value => new TextEncoder().encode(value);

test("extracts TXT and Markdown as source-mapped untrusted records", () => {
  for (const sourceType of ["txt", "md"]) {
    const result = extractTextDocument(bytes("# Heading\nA useful lesson.\n"), { sourceId: "source-1", sourceType });
    assert.equal(result.extractionStatus, "normalized_untrusted");
    assert.equal(result.reviewStatus, "pending_admin_review");
    assert.equal(result.records.length, 2);
    assert.deepEqual(result.records[1].sourceLocation, { lineNumber: 2 });
  }
});

test("parses quoted CSV cells, escaped quotes and multiline values without executing formulas", () => {
  const result = extractTextDocument(bytes('name,note\nAlice,"line one\nline ""two"""\nBob,=SUM(1+2)\n'), { sourceId: "csv-1", sourceType: "csv" });
  assert.equal(result.records.length, 3);
  assert.ok(JSON.parse(result.records[1].text)[1].includes('line "two"'));
  assert.match(result.records[2].text, /SUM/);
});

test("rejects malformed CSV, invalid UTF-8, NUL and oversized inputs", () => {
  assert.throws(() => extractTextDocument(bytes('a,"broken'), { sourceId: "s", sourceType: "csv" }), { code: "text_document_csv_quote_unclosed" });
  assert.throws(() => extractTextDocument(new Uint8Array([0xff]), { sourceId: "s", sourceType: "txt" }), { code: "text_document_utf8_invalid" });
  assert.throws(() => extractTextDocument(bytes("a\u0000b"), { sourceId: "s", sourceType: "txt" }), { code: "text_document_nul_invalid" });
  assert.throws(() => extractTextDocument(new Uint8Array(5 * 1024 * 1024 + 1), { sourceId: "s", sourceType: "txt" }), { code: "text_document_size_invalid" });
});

test("rejects inconsistent CSV rows and empty documents", () => {
  assert.throws(() => extractTextDocument(bytes("a,b\n1,2,3"), { sourceId: "s", sourceType: "csv" }), { code: "text_document_csv_row_width_mismatch" });
  assert.throws(() => extractTextDocument(bytes("  \n"), { sourceId: "s", sourceType: "md" }), { code: "text_document_record_count_invalid" });
});

test("only exact Admin can review and every record needs a decision", () => {
  const extraction = extractTextDocument(bytes("one\ntwo"), { sourceId: "s", sourceType: "txt" });
  assert.throws(() => reviewTextDocumentExtraction(extraction, [], { ...admin, actorSubject: "member" }), { code: "text_document_admin_required" });
  assert.throws(() => reviewTextDocumentExtraction(extraction, [{ recordId: "r1", status: "accepted" }], admin), { code: "text_document_review_incomplete" });
});

test("review preserves source mapping and releases only accepted or edited evidence", () => {
  const extraction = extractTextDocument(bytes("original one\noriginal two"), { sourceId: "s", sourceType: "txt" });
  const reviewed = reviewTextDocumentExtraction(extraction, [
    { recordId: "r1", status: "edited", text: "corrected one" },
    { recordId: "r2", status: "rejected" }
  ], admin);
  assert.equal(reviewed.reviewStatus, "review_complete");
  assert.deepEqual(reviewed.evidenceRecords, [{ recordId: "r1", pageOrSlide: 1, text: "corrected one", confidence: 1 }]);
  assert.equal(extraction.records[0].text, "original one");
});

test("rejects unsafe edits and prevents an all-rejected document from reaching AI", () => {
  const extraction = extractTextDocument(bytes("one"), { sourceId: "s", sourceType: "txt" });
  assert.throws(() => reviewTextDocumentExtraction(extraction, [{ recordId: "r1", status: "edited", text: "" }], admin), { code: "text_document_review_text_invalid" });
  assert.throws(() => reviewTextDocumentExtraction(extraction, [{ recordId: "r1", status: "rejected" }], admin), { code: "text_document_no_accepted_evidence" });
});
