# Phase 91 — PostgreSQL Office Job Queue Repository

## Implemented
- Adds a PostgreSQL repository for metadata-only Office processing jobs.
- Enqueue uses owner-scoped unique idempotency and a transactionally locked lookup for conflicting key reuse.
- Worker claim uses `FOR UPDATE SKIP LOCKED`, bounded leases, incrementing lease generations, and atomic audit events.
- Worker mutations require the exact current worker ID, lease generation, status, and unexpired lease.
- Includes start, heartbeat, owner/admin cancellation, completion, retryable failure, expired-lease recovery, owner-scoped reads, and bounded audit history.
- Job state changes and corresponding append-only audit events are written in the same transaction.
- No raw document bytes, prompts, API credentials, provider responses, or arbitrary error messages are stored in queue metadata.

## Production limitations
- Migration 018 remains unapplied. This repository is not injected into the application runtime and no queue routes or scheduler are enabled.
- No worker process, parser, supervisor, object storage, database connection configuration, or live PostgreSQL instance is provisioned.
- A lease queue provides at-least-once delivery, not exactly-once processing. Parser work and any future side effects must be idempotent and bound to the lease generation.
- Admin authorization must be supplied by a trusted server-side identity layer; this repository only accepts the already-authorized role claim for cancellation.
- The caller must derive ownerUserId from the authenticated server session, never from an untrusted client body.
- Audit metadata is deliberately bounded and must contain only allowlisted operational values.
- No migration apply, worker enablement, AI calls, merge, or deployment is performed.

## Tests
- Uses deterministic PostgreSQL pool/client fakes; no database is contacted.
- Covers transactional enqueue, idempotency, SKIP LOCKED claim, fencing generation, rollback, input validation, owner-scoped reads, and stale-lease rejection.
