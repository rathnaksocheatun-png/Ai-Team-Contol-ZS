# Phase 83 — PDF Parser and OCR Adapter Contracts

## Implemented
- Creates least-privilege parser requests using opaque quarantine references, bounded page limits, and explicit forbidden operations.
- Validates parser response identity and normalizes parser extraction through the existing PDF extraction contract.
- Plans OCR page-by-page using the existing native-text quality heuristic.
- Defines page-rendered artifact metadata validation without accepting URLs or raw image bytes.
- Defines page-scoped OCR requests and validates Khmer (`khm`) and English (`eng`) OCR results.
- Keeps all parser/OCR output marked untrusted for downstream review.

## Not implemented
- No PDF parser binary/library, page renderer, OCR engine, container supervisor, storage, upload endpoint, or executable adapter.
- No network access or provider API calls.
- No changes to worker activation, database, merge, or deployment.
- A production adapter must run behind a real isolated supervisor enforcing Phase 82's resource policy; these contracts alone do not create isolation.
