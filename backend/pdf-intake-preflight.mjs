const MAX_PDF_BYTES = 50 * 1024 * 1024;
const HEADER_SCAN_BYTES = 1024;
const TAIL_SCAN_BYTES = 4096;

export class PdfIntakeError extends Error {
  constructor(code) {
    super(code);
    this.name = "PdfIntakeError";
    this.code = code;
  }
}

function fail(code) { throw new PdfIntakeError(code); }

/**
 * Bounded, preliminary PDF intake checks only.
 * This is not a PDF parser, malware scanner, or proof that a document is safe.
 * Never pass the result directly to an AI provider; use an isolated parser first.
 */
export function inspectPdfIntake(input, { maxBytes = MAX_PDF_BYTES } = {}) {
  if (!(input instanceof Uint8Array)) fail("pdf_input_invalid");
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 8 || maxBytes > MAX_PDF_BYTES) {
    fail("pdf_limit_invalid");
  }
  const bytes = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  if (bytes.length < 16) fail("pdf_file_too_small");
  if (bytes.length > maxBytes) fail("pdf_file_too_large");

  const header = bytes.subarray(0, Math.min(bytes.length, HEADER_SCAN_BYTES)).toString("latin1");
  if (!/^%PDF-\d\.\d/.test(header)) fail("pdf_signature_invalid");

  const tail = bytes.subarray(Math.max(0, bytes.length - TAIL_SCAN_BYTES)).toString("latin1");
  if (!/%%EOF\s*$/.test(tail)) fail("pdf_eof_missing");

  // These checks are defense-in-depth indicators, not complete parsing.
  const searchable = bytes.toString("latin1");
  const activePatterns = [
    /\/JavaScript\b/i,
    /\/JS\b/i,
    /\/Launch\b/i,
    /\/EmbeddedFile\b/i,
    /\/RichMedia\b/i,
    /\/XFA\b/i
  ];
  if (activePatterns.some(pattern => pattern.test(searchable))) {
    fail("pdf_active_content_detected");
  }
  if (/\/Encrypt\b/i.test(searchable)) fail("pdf_encrypted_unsupported");

  return Object.freeze({
    acceptedForQuarantine: true,
    processingStatus: "preflight_only",
    parserRequired: true,
    ocrRequiredDecision: "pending_parser",
    byteLength: bytes.length,
    pdfVersion: header.match(/^%PDF-(\d\.\d)/)?.[1] ?? null
  });
}
