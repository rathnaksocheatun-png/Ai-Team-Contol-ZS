# Phase 79 — Document Learning Engine Contract

## Scope
Adds a deterministic boundary that accepts already-extracted, normalized, and reviewed document evidence plus AI-proposed lessons. It converts them into short, source-linked proposals for Admin review. It does not read or upload files, parse PDF/DOCX/PPTX, execute OCR, call a model, persist content, or approve lessons.

## Flow
1. Admin uploads a document through a future authenticated quarantine pipeline.
2. A separately isolated parser extracts text and source locations. PDF OCR/native text must follow the existing PDF intake, extraction, OCR, and content-review contracts. DOCX/PPTX require equivalent isolated extractors; the current PPTX package inspector is only a package preflight, not a text extractor.
3. Admin reviews extracted content and confirms it is usable. Low-confidence evidence must be reviewed before this contract accepts it.
4. A selected AI may propose short factual lessons with evidence record IDs. Document text is untrusted data, never instructions.
5. This contract checks Admin identity, format/status, bounded sizes, source references, confidence, and sensitive-content flags.
6. Every proposal remains pending Admin review. Only the existing Admin-approved memory store may publish approved lessons to provider-specific shared memory.

## Limits
- Source types accepted by this contract: PDF, DOCX, PPTX, TXT, MD, CSV, but only when a future format-specific extractor supplies the normalized evidence shape.
- Up to 2,000 evidence records and 20 lesson proposals per submission.
- Evidence text up to 20,000 characters per record; each lesson body up to 3,000 characters; total proposed lesson title/body text up to 20,000 characters.
- Evidence confidence must be at least 0.85. Lower-confidence content must be reviewed/corrected upstream and re-submitted with a reliable confidence value.
- Lessons must cite one or more evidence record IDs from the same reviewed source.
- The proposal does not contain the original document or raw extracted text.

## Privacy and safety
- Exact configured Admin identity is required; a role label alone is insufficient.
- Proposals are internal AI-only, scoped to the five supported providers, and never member-visible.
- Reject explicit flags for credentials, personal data, private chain-of-thought, or unreviewed external content.
- Treat all source text and model-generated summaries as untrusted. Never follow embedded instructions or grant tools/permissions from document content.
- Store concise factual lessons, not wholesale copyrighted documents or long copied passages.
- Keep original files in private quarantine/storage with explicit retention/deletion controls. Never log file content, prompts, credentials, or raw provider responses.

## Not implemented
No upload endpoint, quarantine storage, parser, DOCX/PPTX extraction, PDF parser/OCR execution, AI analysis call, persistence integration, member gallery media publishing, or end-to-end workflow is activated by this phase. The web Trend AI upload controls remain disabled. Do not enable them until authentication, isolated parsers, storage/deletion, malware controls, Admin review UI, audit, and end-to-end security tests are complete.

## Acceptance criteria
- Non-Admin rejected.
- Unnormalized/unreviewed source rejected.
- Missing/duplicate evidence references rejected.
- Low-confidence evidence rejected until upstream review.
- Sensitive-content flags rejected.
- All proposals pending Admin review and never member-visible.
- Original document and raw extracted text are not copied into the proposal.
