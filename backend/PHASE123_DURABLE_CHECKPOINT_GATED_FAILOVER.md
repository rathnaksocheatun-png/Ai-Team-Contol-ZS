# Phase 123 — Durable Checkpoint-Gated Provider Failover

## Decision

**SAFER CHECKPOINT GATE ADDED — NOT FULLY ORCHESTRATED OR PRODUCTION READY.**

This phase hardens the existing provider failover transaction so a caller cannot switch providers using an arbitrary checkpoint string. It requires a UUID that is present on a completed, owner-scoped row in `task_execution_stages`. The checkpoint verification, assignment version check, profile validation, assignment update, and audit-event insert all occur in the same PostgreSQL transaction.

This is a verified prior-stage boundary. It is not a single transaction that both completes the current stage and changes the provider assignment. That stronger combined transaction/outbox protocol remains a separate required gate.

## Changes

- `PostgresProviderFailoverStore.switchAtCheckpoint` now validates checkpoint IDs as UUIDs before opening a database connection.
- Recovery to the preferred profile uses the same UUID validation.
- Before any provider assignment mutation, the transaction verifies a completed stage with the same execution run, owner, and checkpoint UUID.
- The existing transaction still locks the execution run and assignment, checks expected version, enforces same billing mode, requires a ready/enabled target from a different provider family for failover, updates the assignment, and appends the audit event.
- Tests now cover a valid durable checkpoint, rejection of a caller-supplied checkpoint that has no matching completed stage, and rejection of malformed checkpoint IDs before database access.

## Atomicity boundary and remaining limitation

The assignment transition and its audit event are atomic with each other, and the checkpoint is verified in that transaction. The stage completion itself was committed earlier by `PostgresExecutionStageStore.completeStage`; it is not part of the same transaction as the provider switch.

This deliberately prevents a fake checkpoint from authorizing failover, but does not yet satisfy the strongest stage-completion-plus-assignment atomicity requirement. A future orchestrator must either:
1. own a single transaction that completes a stage and performs an authorized assignment transition together, or
2. write a durable transactional outbox event alongside stage completion, with an idempotent consumer, deduplication, and reconciliation.

Do not claim this phase provides automatic failover or automatic recovery. The stores are not wired into the gateway, orchestrator, production runtime, or worker.

## Required next gates

- Run backend tests and CodeQL on the exact resulting commit.
- Resolve Dependency Review's persistent GitHub API Forbidden result without disabling the check.
- Add real PostgreSQL integration tests using separate physical connections for row locks, concurrent version conflicts, duplicate correlation IDs, rollback, owner isolation, and cancellation races.
- Implement and test the single orchestrator-owned transaction or transactional-outbox protocol.
- Verify provider assignment role/profile correspondence against the approved plan and ensure no stage can be executed under an unapproved profile.
- Rehearse migrations 020 and 021 against disposable PostgreSQL; do not apply them to a persistent database without explicit owner approval.
- Review repository visibility with the owner: it was previously observed as public despite the intended private use.

## Explicitly not done

- No provider API calls, paid usage, or credentials.
- No migration applied to a persistent database.
- No worker, scheduler, or production runtime activated.
- No GitHub source-code execution or repository writes from the application.
- No merge or deployment.
- PR #38 remains Draft and unmerged.
