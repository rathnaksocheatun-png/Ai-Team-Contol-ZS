# Phase 32 — Background Worker and Task Queue

## Added foundations
- PostgreSQL queue adapter verifies an injected trusted execution-confirmation proof before moving a run from awaiting confirmation to queued.
- Atomic job claim uses a single UPDATE with a SELECT ... FOR UPDATE SKIP LOCKED candidate, a one-worker lease capped at 120 seconds, and a two-attempt maximum.
- Heartbeats require the current worker identity and an unexpired lease.
- Owner-scoped cancellation immediately cancels queued work and marks running work as cancelling.
- Failed work may be retried once after a 10-second delay, only while the preflight remains unexpired. Terminal/cancelled work is not re-queued.
- Worker framework is disabled by default, limited to one worker slot, bounds each handler to 120 seconds, forwards AbortSignal, and returns sanitized status only.
- Added migration 009 for queue scheduling and heartbeat metadata.

## Deliberate non-activation
- No production worker is started or registered by the runtime.
- No provider gateway or GitHub write adapter is connected to the worker.
- No provider calls, API charges, shell execution, repository reads/writes, branch/commit/PR creation, merge, or deployment.
- Migration 009 is not applied to any live database.
- A trusted explicit confirmation verifier must be provided by a future authenticated cost-consent flow before enqueue can occur.
- A timeout aborts the handler signal; JavaScript cannot forcibly terminate a handler that ignores cancellation, so future handlers must honor AbortSignal.
- Merge and deployment remain manual.
