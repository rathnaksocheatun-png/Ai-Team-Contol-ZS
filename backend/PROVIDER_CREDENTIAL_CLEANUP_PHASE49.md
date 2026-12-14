# Phase 49 — Provider Credential Recovery & Cleanup Worker Readiness

## Changes
- Cleanup queue records are bound to owner, provider, and encrypted secret reference by a composite foreign key.
- Queue claiming uses PostgreSQL row locks with SKIP LOCKED and a bounded lease; expired leases can be reclaimed.
- Retry attempts are capped at eight and transition to a dead-letter state. Only allow-listed error codes are stored.
- The processor re-checks whether a profile still references the exact owner/provider/secret tuple before deletion.
- A still-referenced secret keeps its cleanup job and is retried with bounded exponential backoff; it is not silently discarded.
- Processor results and logs never include credential payloads or raw vault errors.

## Deliberate non-activation
- Processor exposes one explicit processOne operation; it has no timer, startup hook, or background loop.
- No worker is registered or enabled. No database was connected and no migration was applied.
- Tests use fake queue, profile store, and vault only. No provider API, credential, billing, or network calls.
- Production still requires a transaction/locking strategy to prevent a profile-reference race, idempotent vault deletion, monitoring, operator enablement, and a recovery procedure.
- PR remains draft; no merge or deployment.
