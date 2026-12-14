# Phase 67 — Design Slide

Status: product scope, Design Slide navigation/panel, local-only PDF/PPTX file signature validation, prompt field, animation preference preview, inactive generate control, and a backend ZIP/PPTX package safety inspector with unit tests are implemented. The inspector is not connected to an upload endpoint. The browser prototype does not upload files to the server, invoke an AI provider, edit PowerPoint files, or export presentations. Those operations remain disabled until authenticated upload, isolated processing, content extraction/comparison, and preservation tests are implemented.

## Product scope

Add one workspace tab named **Design Slide** for students and university learners. It is the only new product capability in this phase. Do not add Research & Data Analyst or Document & Office Assistant as separate features.

### User flow

1. Open Design Slide.
2. Upload an existing PowerPoint \`.pptx\` presentation.
3. Enter a natural-language prompt describing the requested visual changes.
4. Preview a proposed redesign.
5. Export a new, editable \`.pptx\` while retaining the untouched original.

The initial release targets \`.pptx\`. Other formats must not be accepted until conversion behavior and content preservation can be validated.


## Implemented package safety inspection

The backend includes `pptx-package-inspector.mjs`, a bounded package-level validator that:
- Limits input to 50 MB, archive entries to 2,000, each uncompressed entry to 25 MB, total uncompressed content to 100 MB, and compression ratio to 100:1.
- Rejects malformed ZIP directories, multi-disk and ZIP64 archives, encryption, unsupported compression/flags, duplicate or traversal paths, inconsistent local headers, corrupt CRC/decompression, and missing required PowerPoint parts.
- Rejects macro/VBA, ActiveX, embedded OLE/package content, and XML DTD/entity declarations.
- Confirms a presentation part and validates that slide IDs resolve to existing slide XML parts.
- Returns only basic package metadata (slide count, entry count, notes/chart/media presence); it does not extract full text, prove content preservation, or rewrite the deck.

This inspector is not yet exposed through an HTTP route and must not be treated as a complete Office document sanitizer. Uploaded files remain untrusted, and a maintained XML parser plus deeper relationship/content validation are required before production processing.

## Content-preservation requirements (release blockers)

- Never overwrite the uploaded original. Work on an isolated copy and retain a recoverable original.
- Preserve slide count, slide order, all text, speaker notes, tables, chart values, hyperlinks, and embedded media unless the user explicitly requests a content edit.
- By default, the prompt controls visual presentation only: layout, typography, spacing, theme, colors, backgrounds, and visual hierarchy. Do not paraphrase, summarize, translate, or remove source text.
- Extract and snapshot source text and structured content before editing. Compare the output against the source before allowing export.
- Validate slide count/order, normalized text runs, table cell values, chart series/category/value data, notes, hyperlinks, and media references where supported.
- If any content is missing, altered unexpectedly, or cannot be validated, block the final export and explain the affected slide/object. Never claim perfect preservation for unsupported PowerPoint constructs.
- Unsupported or complex objects must be retained unchanged or flagged for manual review; do not silently flatten or discard them.
- Provide before/after preview, per-slide review, and a restore-original option.
- Export as a new editable PowerPoint file, never a flattened image-only deck.

## Animation requirements

- Add restrained, presentation-appropriate native PowerPoint transitions and object animations.
- Keep animation optional and user-controllable (none / subtle / dynamic).
- Respect reduced-motion preference in the web preview.
- Preserve existing animations where supported; if the editor cannot preserve a specific animation, keep the original object/slide unchanged and disclose the limitation.
- Validate that animations do not cover, hide, reorder, or remove source content.


## AI prompt policy

Design Slide uses the shared five-provider prompt registry in 'ai-provider-prompts.mjs'. The task contract defaults to visual-only redesign and treats all slide contents as untrusted data. The same security, human-approval, privacy, and truthfulness rules apply to OpenAI, Anthropic, Google, DeepSeek, and xAI. Prompt rules are not a substitute for server-side file validation, authorization, isolation, and preservation checks.

## AI and execution controls

- Use the user's explicitly selected ready provider profile and the existing Free/Paid mode rules.
- Any automatic provider substitution must obey the Phase 66 same-billing-mode, eligibility, audit, and safe-boundary rules. Do not create a separate billing path.
- Ask for confirmation before starting a generation that may consume paid API credits. Show the selected provider and mode.
- Never send the uploaded file to an external provider until the user has explicitly started the operation and the product clearly discloses the selected provider.
- Treat uploaded Office files as untrusted input. Scan/validate archive structure, enforce file-size and decompression limits, reject macros/embedded executable content for the initial release, and sanitize extracted XML.
- Keep uploaded files private to the authenticated user; use short-lived processing storage and explicit deletion/retention rules.
- Do not expose file contents, API credentials, or provider raw responses in logs.

## Acceptance tests before activation

1. Round-trip a deck with mixed fonts, text boxes, tables, charts, notes, hyperlinks, images, grouped objects, and existing animations.
2. Verify exact slide count/order and preservation snapshots.
3. Verify table and chart data are unchanged.
4. Verify all text runs are retained when the prompt requests visual-only redesign.
5. Verify export is blocked when preservation comparison fails.
6. Verify unsupported objects are preserved or explicitly flagged, never silently removed.
7. Verify output opens in Microsoft PowerPoint and remains editable.
8. Verify original file remains downloadable/restorable.
9. Verify malicious, malformed, oversized, macro-enabled, and decompression-bomb files are rejected safely.
10. Verify Free/Paid provider selection, explicit paid-cost confirmation, cancellation, and no unintended provider calls.
11. Verify accessible preview, keyboard operation, and reduced-motion behavior.

## Delivery boundary

Phase 67 adds the Design Slide navigation entry, local-only file selection and basic PPTX package signature checks, prompt and animation preference controls, an inactive generate button, UI contract tests, a bounded backend ZIP/PPTX package inspector with tests, and this product/engineering contract. No file upload endpoint, AI generation, PowerPoint mutation, or export is active yet. Do not enable the generate button until authenticated upload, isolated processing, preservation validation, and security acceptance tests pass.

Future feature ideas mentioned by the user are intentionally not added to scope.


## PDF-to-Slides workflow (Phase 69 scope addition)

### User experience
- Accept a PDF upload (maximum 50 MB in the initial product contract) and a user-written prompt.
- Show two clearly labeled modes: **Redesign PowerPoint** and **Create slides from PDF**.
- For PDF, let the user describe the target audience, presentation purpose, approximate slide count, language, visual theme, level of detail, and animation preference in ordinary prompt text.
- Produce an editable PowerPoint deck (`.pptx`) with a coherent title slide, section flow, readable layouts, and a closing/summary slide when appropriate.
- Show an extracted-content/slide-outline preview and ask the user to review it before final generation.
- Preserve the PDF upload unchanged and provide a clear distinction between source facts and AI-created design elements.

### PDF content extraction and fidelity
- Extract selectable PDF text and page structure with a maintained, sandboxed PDF parser.
- Render page images only where needed for layout, diagrams, charts, scanned pages, or visual context; use OCR for scanned pages and label OCR-derived text as lower confidence.
- Keep page number and source-region provenance for extracted facts so the user can trace slide content to the PDF.
- Preserve names, dates, units, numerical values, citations, formulas, tables, and chart values. Never invent missing values or citations.
- Do not silently omit dense, unreadable, password-protected, encrypted, damaged, or unsupported pages. Flag the affected page and ask for a clearer source or explicit user decision.
- Summarization and reorganization are permitted in this PDF-to-new-slides workflow because the user is asking to create a new presentation; however, the system must not change factual meaning or fabricate details. Provide source references in speaker notes or a slide-level source panel where practical.
- Clearly identify any generated illustration, decorative visual, or explanatory diagram that is not present in the source PDF.

### PDF security and privacy
- Treat PDFs as untrusted input. Validate MIME/signature and parse in an isolated, resource-limited process.
- Enforce file-size, page-count, CPU, memory, decompression, and output-size limits.
- Do not execute embedded scripts, launch external links, or fetch remote resources from the document.
- Keep the source private to the authenticated user, disclose the selected AI provider before sending document content, and require explicit confirmation before any generation that may use paid credits.
- Do not store document text or page images in logs. Apply short-lived storage and explicit deletion/retention controls.

### PDF acceptance tests before activation
1. Selectable-text PDF, multi-column PDF, scanned PDF, mixed text/image PDF, charts, tables, and diagrams.
2. Validate OCR uncertainty and page-level source traceability.
3. Verify exact numeric values, dates, names, units, formulas, and citations against the source.
4. Ensure unreadable or unsupported pages are flagged rather than silently skipped.
5. Verify generated PPTX opens and remains editable, with text and objects not flattened into page screenshots.
6. Verify the original PDF remains unchanged and can be removed under the retention policy.
7. Verify malformed, oversized, encrypted/password-protected, and resource-exhaustion PDFs fail safely.
8. Verify the selected provider, Free/Paid mode, paid-cost confirmation, cancellation, and no provider calls before explicit start.

The existing local browser check only recognizes the `%PDF-` signature or ZIP signature for PPTX. This is a file-type hint, not full validation; all authoritative PDF parsing and safety checks must run server-side before any provider call.
