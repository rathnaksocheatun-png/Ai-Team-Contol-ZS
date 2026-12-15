# Phase 70 — PDF Processing Backend

## Scope
Phase 70 begins with a deterministic, bounded PDF intake preflight. It does not implement a public upload route, PDF parsing, OCR, AI generation, preview, or PowerPoint export.

## Preflight module
- `pdf-intake-preflight.mjs` accepts Uint8Array input only.
- Enforces a maximum 50 MiB file size and bounded header/tail checks.
- Requires a PDF header and EOF marker.
- Rejects obvious active-content indicators and encrypted PDFs.
- Returns `processingStatus: preflight_only` and `parserRequired: true`.
- The result means only that preliminary checks passed for quarantine; it is not a security verdict.

## Mandatory next-stage architecture
1. Authenticated upload endpoint with CSRF protection, per-user ownership, request limits, and rate limits.
2. Private quarantine storage with random object identifiers; never trust client filenames or MIME types.
3. Isolated parser process/container with no network access, read-only runtime, strict CPU/memory/time/page limits, and patched maintained PDF libraries.
4. Parser-based structural validation and extraction of text, page dimensions, images, and table candidates.
5. OCR only for pages where text extraction is insufficient; preserve page references and confidence values.
6. Normalize extracted content into a source-mapped representation. Keep page number, object type, extracted text, and confidence.
7. Require review of low-confidence extraction before sending content to a selected AI provider.
8. Keep original upload immutable; define private retention and deletion behavior before enabling uploads.
9. Never log document contents, prompts, credentials, or extracted personal data.

## Explicit non-goals / safety gates
- This preflight is not a PDF parser, antivirus scanner, content sanitizer, or guarantee against malformed/polyglot files.
- Regex checks can miss compressed or encoded active content. The isolated parser remains mandatory.
- No PDF bytes or extracted content are sent to AI by this module.
- No paid provider calls, upload endpoint, worker, generation, or export is enabled by this phase.
- Do not connect this module to `server.mjs` until authentication, quarantine storage, isolation, deletion, and end-to-end tests are complete.
- Do not change the existing PowerPoint redesign flow or replace existing application architecture.
