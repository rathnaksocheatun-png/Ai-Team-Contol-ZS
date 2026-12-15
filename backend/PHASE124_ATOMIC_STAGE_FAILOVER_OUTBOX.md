# Phase 124 — Atomic Stage Completion and Provider Failover Outbox

## Decision

**DURABLE OUTBOX FOUNDATION ADDED — NOT PRODUCTION READY.**

Phase 124 adds a transactional outbox boundary so a completed stage and its requested provider failover intent are committed together. A separate consumer applies the provider assignment transition and audit event in a second transaction. This is an at-least-once delivery design with idempotent transactional consumption, not a claim of exactly-once external provider execution.

## Changes

### Migration 022

Adds `task_provider_failover_outbox` with:
- owner- and run-scoped foreign keys;
- role, completed-stage checkpoint, expected assignment version, target profile, typed reason, and correlation ID;
- uniqueness on `(execution_run_id, role, correlation_id)`;
- pending, processed, and cancelled states with timestamp consistency checks;
- an FK to the unique stage checkpoint and owner-scoped target provider profile.

Migration 022 is a proposal only and has not been applied to any persistent database.

### Stage completion transaction

`PostgresExecutionStageStore.completeStage` now accepts an optional, strictly validated `failoverIntent`. When supplied, the same database transaction:
1. locks and verifies the active execution run;
2. completes the stage using its current unexpired worker lease and server-issued checkpoint;
3. inserts the outbox intent referencing that checkpoint and the completed stage role;
4. commits both or rolls both back.

The intent contains only typed limit reasons (`rate_limited` or `quota_exceeded`), an explicit expected assignment version, a UUID target profile, and a bounded correlation ID. It does not itself call a provider.

### Outbox consumer

`PostgresProviderFailoverStore.processOutboxEvent`:
- locks one outbox event and is safe to replay after it is processed;
- checks run state, owner, role, stage ID, and checkpoint;
- checks assignment version and requires the current preferred profile still be active;
- verifies the target is enabled, ready, same billing mode, and a different provider family;
- updates the assignment, appends the audit event, and marks the outbox event processed in one transaction;
- marks pending events cancelled instead of switching providers when the run is cancelling/cancelled;
- rolls back on stale versions, invalid target profiles, or audit/DB failures, leaving the event pending for explicit reconciliation.

The outbox consumer is a storage method only. No scheduler, polling loop, runtime injection, or worker is activated.

## Delivery and retry semantics

The outbox row is durable with stage completion. Consumer processing is idempotent because the event row is locked and the assignment update, audit insert, and processed marker commit together. A crash before commit rolls the transaction back; a replay can retry. A stale assignment version or target-profile failure is not silently retried or bypassed; it remains pending and requires reconciliation. Correlation uniqueness prevents a second intent with the same run/role/correlation key.

This does not make provider calls idempotent. No provider call is performed by this phase. Ambiguous provider timeouts must still not trigger blind re-execution.

## Validation status and required gates

- Unit tests were added for same-transaction stage/outbox creation, invalid intent rejection, outbox processing, replay idempotency, stale assignment version rollback, and cancellation.
- Run Backend Tests and CodeQL against the exact resulting commit before claiming validation.
- Dependency Review still needs resolution of GitHub API Forbidden without disabling the check.
- Real PostgreSQL integration tests on separate physical connections are still required for row-lock behavior, concurrent consumers, uniqueness races, transaction rollback, and cancellation races.
- Rehearse migrations 020–022 on disposable PostgreSQL. Do not apply them to persistent data without explicit owner approval.
- Review repository visibility: the repository was last confirmed public although the project is intended for limited private use.

## Explicitly not done

- No provider API calls, paid usage, or credentials.
- No migrations applied to a persistent database.
- No worker, scheduler, automatic polling, or production runtime activation.
- No GitHub source-code execution by the app.
- No PR merge or deployment.
- PR #38 must remain Draft and unmerged.
