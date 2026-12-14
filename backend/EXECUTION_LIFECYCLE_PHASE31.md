# Phase 31 — Bounded Execution Lifecycle and Change Validation

## Added foundations
- Explicit lifecycle transition rules: awaiting confirmation → queued → running → completed/failed, with cancelling/cancelled paths.
- Worker leases are capped at 120 seconds; attempt count is bounded to two.
- Cancellation of queued work is immediate; running work moves to cancelling and must be finalized as cancelled.
- Retry is limited to failed, unexpired runs within the attempt cap.
- Proposed change-set validator rejects path traversal, absolute/backslash paths, duplicate paths, deletes, symlinks/executable modes, binary content, protected .git/.github/workflows/config/credential paths, generated dependency/build directories, credential-like content, more than 20 files, files over 64 KiB, and total payload over 256 KiB.
- PostgreSQL migration 008 adds lifecycle and worker lease metadata.

## Deliberate non-activation
- The lifecycle and validator are tested library foundations only; not exposed as a public queue endpoint and not wired to a worker.
- No provider calls, charges, shell execution, repository writes, branch creation, or PR creation.
- Migration 008 is not applied to a live database.
- Every future proposed change still requires a separate human review of the exact diff.
- Merge and deployment remain manual and unavailable to the AI worker.
