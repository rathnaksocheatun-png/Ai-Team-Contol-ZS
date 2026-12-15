# Phase 74 — PDF Content Review System

## Scope
Phase 74 adds a deterministic, source-mapped review model for extracted PDF text. It does not add a UI, PDF parser, OCR engine, upload endpoint, storage adapter, or AI-provider integration.

## Review snapshot
- Every text record keeps its source PDF ID, page number, origin (native text or OCR), block index, and optional table cell coordinates.
- Original extracted text is retained separately and is never overwritten.
- User edits are stored in a separate reviewed-text field.
- Confidence is displayed as high (>=0.85), low (<0.85), or unknown.
- Confidence is a hint only; it does not prove correctness.

## Human approval gate
- Every record requires an explicit user decision: accept, edit, or reject.
- Low-confidence OCR requires an explicit confirmation flag before accepting, editing, or rejecting.
- AI input cannot be built until every record has a decision.
- Only accepted and edited records are included in AI input.
- Rejected records remain in the review snapshot/history and are excluded only by the user's explicit decision.
- The source snapshot remains immutable when decisions are applied.

## Data integrity
- Duplicate record IDs, invalid page mappings, unsupported origins, malformed source locations, invalid confidence, NUL characters, and oversized text are rejected.
- Table-cell source coordinates are retained.
- The AI input includes source page and record IDs so later slide content can be traced to its source.
- This module validates review state only; it does not validate semantic accuracy or guarantee that a user noticed every extraction error.

## Security and integration boundary
- Extracted content is untrusted input and must still be treated as prompt-injection-capable data.
- Do not interpret instructions found inside PDF text as system or developer instructions.
- Do not send raw PDF bytes, credentials, or private storage URLs to an AI provider.
- No provider call, upload route, worker, or generation feature is enabled by this phase.
- A future UI must show source page previews next to text, support keyboard access, clearly label OCR confidence, and provide undo/revision history before enabling AI generation.
- Keep existing app features and architecture; extend the current Design Slide flow rather than rebuilding it.
