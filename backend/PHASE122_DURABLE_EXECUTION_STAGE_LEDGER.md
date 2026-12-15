# Phase 122 — Durable Execution Stage Ledger

## Decision

**FOUNDATION ADDED — NOT INTEGRATED OR READY FOR EXECUTION.**

This phase adds a proposed PostgreSQL migration and an owner-scoped stage-store adapter. It does not activate the worker, call AI providers, perform GitHub writes, apply migrations, or connect stage completion to provider failover.

## Files added

- `backend/migrations/021_execution_stage_ledger.sql`
- `backend/postgres-execution-stage-store.mjs`
- `backend/postgres-execution-stage-store.test.mjs`

Updated migration catalog review and its tests to include migration 021 and validate its key ownership/idempotency constraints.

## Stage model

Each stage records its execution run and owner, stable stage ID, ordered sequence, role, owner-scoped provider profile, unique owner-scoped idempotency key, state, bounded attempt count, worker lease, opaque result reference, SHA-256 output digest, and checkpoint UUID issued only after successful completion.

The schema uses owner-scoped foreign keys to execution runs and provider profiles. It includes uniqueness constraints for run/stage, run/sequence, owner/idempotency key, and checkpoint ID.

## Store behavior

- `createStages` requires an owned, active, unexpired run and ready/enabled provider profiles belonging to the same owner.
- `claimStage` requires a running run, only allows the next ordered stage after all earlier stages completed, and uses a fresh lease token. Expired leases are evaluated by PostgreSQL time, not the application clock.
- `completeStage` locks the run, checks that the run remains running, and accepts only the current worker's unexpired lease token. It creates the checkpoint ID internally and commits the completed stage and checkpoint in one transaction.
- `verifyCheckpoint` checks owner, run, stage, checkpoint ID, output digest, and completed state.
- `cancelIncompleteStages` requires the run already be in cancelling/cancelled state and clears leases while marking unfinished stages cancelled.
- Reads are owner-scoped and bounded.

## Important boundaries

1. This is an internal adapter, not an HTTP API. Do not expose methods that mint checkpoints to clients or arbitrary plugin callers.
2. A checkpoint proves only that this store committed a stage completion record. The future trusted orchestrator must ensure the recorded result was actually produced by the approved stage and that the output reference is durable and sanitized.
3. Stage completion and provider-assignment failover are not yet one atomic transaction. The failover store still accepts a checkpoint string and must not be integrated until a single orchestrator-owned transaction or transactional-outbox protocol verifies the checkpoint and changes the assignment together.
4. Ambiguous provider timeouts must not trigger blind retries. This phase does not implement retry orchestration.
5. Migration 021 depends on Migration 020's composite unique constraint and is only a proposal. Neither migration 020 nor 021 has been applied to a persistent database.
6. Fake-pool tests are not a substitute for real PostgreSQL concurrency, rollback, and lease-fencing rehearsals.

## Required next gates

- Run the full backend test suite and CodeQL on the exact resulting commit.
- Rehearse migrations 020 and 021 on a disposable PostgreSQL database with separate physical connections.
- Add real database tests for concurrent claims, lease expiry, stale-worker fencing, cancellation races, rollback, and checkpoint verification.
- Independently review the trust boundary around result references and checkpoint minting.
- Design a single atomic/outbox boundary for stage completion plus provider failover before connecting the two stores.

## Explicitly not done

- No provider API calls or paid usage.
- No secrets read or written.
- No migration applied.
- No worker, scheduler, GitHub write, merge, or deployment enabled.
- PR #38 remains Draft and unmerged.
