# Phase 90 — Secure Worker Queue & Job Orchestration

## Implemented contracts
- Adds bounded metadata-only Office job requests for DOCX, PPTX, and PDF inspection.
- Adds owner-scoped idempotency comparison: a repeated key reuses only the same source, job type, and request digest; conflicting reuse fails.
- Adds pure state transitions for claim, start, heartbeat, cancellation, completion, retryable failure, and expired lease recovery.
- Enforces a maximum of five attempts, a five-minute maximum lease, bounded retry delay, worker lease ownership, and safe error-code allowlists.
- Adds migration 018 with durable job and append-only event tables, owner-scoped idempotency uniqueness, claim/expired-lease indexes, and metadata-only audit records.
- Queue claim implementation is specified to use transactional row locking (FOR UPDATE SKIP LOCKED) and state compare-and-swap.

## Not implemented / trust boundaries
- Migration 018 is not applied to any database.
- No PostgreSQL queue repository, worker process, scheduler, broker, supervisor connection, parser, upload route, or runtime integration is enabled.
- No raw file bytes, prompts, credentials, tokens, or parser output are stored in queue records or audit metadata.
- Pure transition functions do not provide durable atomicity, authorization, replay protection, or exactly-once execution. Production requires transactions, idempotent downstream operations, lease fencing, and append-only event writes.
- A lease is an at-least-once delivery mechanism, not proof of exactly-once processing. Every side effect must be independently idempotent.
- Worker execution remains disabled; no AI provider calls, merge, or deployment occur.

## Validation
- Unit tests cover request validation, idempotency conflicts, bounded claims, lease ownership, cancellation, retry budget, lease expiry, and completion digest requirements.
- Migration catalog test is updated for version 018.
