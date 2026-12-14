# Phase 73 — PDF Rendering Contract

## Scope
Phase 73 defines bounded page raster targets, a renderer output metadata contract, and an ordered page manifest. It does not install or run a PDF renderer and does not connect PDF bytes to a renderer.

## Rendering targets
- Page dimensions are expressed in PDF points (1/72 inch).
- DPI is bounded from 72 to 300; default is 150.
- Each rendered dimension is limited to 10,000 pixels.
- Each page is limited to 40 million pixels.
- Complete manifest is limited to 500 pages and 500 million aggregate pixels.
- Accepted output formats are PNG and JPEG only. SVG is not accepted as renderer output.

## Source mapping and validation
- Every render result must match the exact requested source page number and dimensions.
- The application stores only an opaque internal image ID in the normalized manifest; raw image bytes are handled by a future private storage adapter.
- Rendered output remains `rendered_untrusted` until independently validated.
- Page manifests must be complete and ordered; missing, duplicated, or reordered pages are rejected.
- Per-page output metadata is bounded to 30 MiB.

## Required isolated renderer
A production renderer must:
- Run in a separate, patched, resource-limited process/container with no network access.
- Read only quarantined input and write only to a private per-job output directory.
- Have no shell command interpolation or caller-controlled executable path.
- Enforce CPU, memory, wall-clock, page-count, pixel, and output-byte limits.
- Terminate on timeout and clean temporary data on success, failure, or cancellation.
- Validate actual file signatures and decoded image dimensions; MIME metadata alone is not proof.
- Never expose renderer output through public URLs.

## OCR integration and product boundary
- Only after renderer output passes byte-signature and dimension validation may it be sent to the isolated OCR adapter.
- OCR text and native PDF text remain separate, page-linked, untrusted source records.
- No AI provider call, upload route, renderer binary, OCR engine, preview, or PPTX export is enabled by this phase.
- Do not wire the renderer to the existing worker until authentication, quarantine storage, isolation, retention/deletion, cancellation, and end-to-end security tests are complete.
- Existing PPTX redesign behavior and other application features must remain unchanged.
