import test from "node:test";
import assert from "node:assert/strict";
import { inspectPdfIntake, PdfIntakeError } from "./pdf-intake-preflight.mjs";

function pdf(body = "simple content") {
  return new TextEncoder().encode("%PDF-1.7\n" + body + "\n%%EOF\n");
}

test("accepts a bounded PDF signature for quarantine only", () => {
  const result = inspectPdfIntake(pdf());
  assert.equal(result.acceptedForQuarantine, true);
  assert.equal(result.processingStatus, "preflight_only");
  assert.equal(result.parserRequired, true);
  assert.equal(result.ocrRequiredDecision, "pending_parser");
  assert.equal(result.pdfVersion, "1.7");
});

test("rejects non-PDF, truncated, and oversized input", () => {
  for (const [input, code] of [
    [new TextEncoder().encode("this is definitely not a PDF"), "pdf_signature_invalid"],
    [new TextEncoder().encode("%PDF-1.7\\ntruncated document body"), "pdf_eof_missing"]
  ]) {
    assert.throws(() => inspectPdfIntake(input), error =>
      error instanceof PdfIntakeError && error.code === code);
  }
  assert.throws(() => inspectPdfIntake(new Uint8Array(0)), /pdf_file_too_small/);
  assert.throws(() => inspectPdfIntake(pdf(), { maxBytes: 8 }), /pdf_file_too_large/);
});

test("rejects obvious active-content indicators and encrypted PDFs", () => {
  for (const marker of ["/JavaScript", "/JS", "/Launch", "/EmbeddedFile", "/RichMedia", "/XFA", "/Encrypt"]) {
    assert.throws(() => inspectPdfIntake(pdf(marker)), error =>
      error instanceof PdfIntakeError &&
      ["pdf_active_content_detected", "pdf_encrypted_unsupported"].includes(error.code));
  }
});

test("rejects invalid limits and non-byte input", () => {
  assert.throws(() => inspectPdfIntake("pdf"), /pdf_input_invalid/);
  assert.throws(() => inspectPdfIntake(pdf(), { maxBytes: 0 }), /pdf_limit_invalid/);
  assert.throws(() => inspectPdfIntake(pdf(), { maxBytes: 51 * 1024 * 1024 }), /pdf_limit_invalid/);
});

test("does not claim to parse, scan, extract, or sanitize PDF content", () => {
  const result = inspectPdfIntake(pdf());
  assert.equal("text" in result, false);
  assert.equal("pages" in result, false);
  assert.equal("safe" in result, false);
  assert.equal(result.processingStatus, "preflight_only");
});
