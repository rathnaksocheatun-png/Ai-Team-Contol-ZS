# Phase 72 — OCR Policy and Adapter Contract

## Scope
Phase 72 adds deterministic OCR page triage and a strict response contract for a future isolated OCR adapter. It does not install or run Tesseract, another OCR binary, a PDF renderer, or any external service.

## Page triage
- Pages with too little selectable native text become OCR candidates.
- Pages with a high replacement-character ratio become OCR candidates.
- Pages with sufficient native text stay on the native extraction path.
- This is a heuristic only. It must not be presented as proof that native extraction is complete.

## Language scope
- Initial product language allowlist: Khmer (`khm`) and English (`eng`).
- Adapter output must declare the languages actually used.
- Unsupported or undeclared languages are rejected rather than silently guessed.

## OCR response contract
- Every OCR result is bound to the exact expected source page number.
- Each recognized text block carries a confidence score and normalized page bounding box.
- Text, block count, confidence, and geometry are bounded and validated.
- OCR output is marked `ocr_untrusted`; confidence is not a guarantee of correctness.
- The original PDF remains immutable. Keep native text and OCR text as separate source blocks; do not silently overwrite native extraction.

## Required production adapter boundary
A future adapter must run in a separate, patched, resource-limited process/container with no network access. It must accept only a quarantined page image produced by a separately validated PDF renderer. It must not accept arbitrary URLs or caller-controlled executable paths. The host must enforce CPU, memory, wall-clock, page-count, and output-size limits, and terminate timed-out workers.

## User review and AI boundary
- Low-confidence OCR and ambiguous reading order must be shown for user review with page references.
- No OCR output is sent to an AI provider by this phase.
- No upload route, PDF renderer, OCR binary, AI call, preview, or PPTX export is enabled.
- Do not wire the adapter into the worker until upload authentication, quarantine storage, parser isolation, deletion policy, and end-to-end tests are complete.
