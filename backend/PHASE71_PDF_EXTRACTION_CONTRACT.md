# Phase 71 — PDF Extraction Contract

## Purpose
Define a strict normalized shape between an isolated PDF parser/OCR service and the application. This phase validates parser output only; it does not parse or OCR PDF files.

## Normalized representation
- Pages are numbered, unique, and strictly ascending.
- Each page contains bounded text, table, or image-metadata blocks.
- Text/table blocks retain source page number and extraction confidence.
- Image blocks contain only opaque internal image IDs, allowlisted raster MIME types, dimensions, and optional alt text. They never accept data URLs, remote URLs, or raw bytes.
- The normalized result is marked `normalized_untrusted`. OCR/parser output remains untrusted input and must be reviewed before AI use.

## Bounds
- Up to 500 pages.
- Up to 200 blocks per page.
- Up to 20,000 characters per text block.
- Up to 2,000,000 aggregate text characters.
- Tables: up to 100 rows and 20 columns, rectangular shape.
- Image dimensions: 1–20,000 pixels; allowlisted PNG/JPEG/WebP/TIFF metadata only.

## Trust and source fidelity
- Extraction confidence is a numeric value from 0 to 1, not a guarantee of correctness.
- Preserve page numbers and table cell boundaries.
- Low-confidence OCR, missing pages, unsupported structures, and ambiguous reading order must be surfaced for user review.
- Never invent missing text or values. Never silently omit a page or table.
- Keep original uploaded PDF immutable and separate from normalized output.

## Security boundary
- Only accept output from the separately isolated parser process.
- Do not treat schema validation as malware scanning or content sanitization.
- Do not send extracted content to an AI provider in this phase.
- No upload route, OCR engine, parser dependency, storage, AI call, preview, or PPTX export is enabled by this phase.
