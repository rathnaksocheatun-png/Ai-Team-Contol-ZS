# Phase 135 — Trusted Orchestrator Failure Binding

Status: binding implementation and exact-head CI validation passed on commit `8c0e33e1501ea5dc82ce5a2013903032bfb66408`.

## Objective

Close the trust gap between an adapter-origin provider error and the durable stage failover transaction. Evidence created by the provider adapter is not sufficient by itself: the orchestrator must bind it to the exact approved task, execution run, failed stage, durable attempt, prior safe checkpoint, provider assignment version, owner, role, provider profile, and billing mode.

## Implemented

- Added `provider-failure-orchestrator-binding.mjs`.
  - Accepts only module-private trusted provider failure evidence.
  - Issues a module-private binding capability containing owner, task ID, execution run ID, approved plan SHA-256, stage ID, attempt ID, safe checkpoint ID, role, provider profile/provider ID, billing mode, assignment version, next profile, correlation ID, and evidence ID.
  - Rejects mismatched evidence owner/profile/provider/role/billing mode, malformed IDs/digests, and invalid assignment versions.
- Updated `PostgresExecutionStageStore.failStageWithProviderEvidence`.
  - Requires the trusted orchestrator binding capability in addition to adapter evidence.
  - Rechecks the binding against the active task approval and exact approved plan digest.
  - Rechecks attempt ID, failed stage, role, source profile/provider, explicit billing mode, assignment version, next profile, correlation ID, and prior checkpoint against locked PostgreSQL rows before any mutation.
  - A plain object or adapter evidence without orchestrator binding is rejected before database access.
- Updated the actual PostgreSQL integration test to build the orchestrator binding from owner-scoped durable task/run/stage/attempt/assignment/checkpoint data, then execute the existing real failure → outbox → failover → retry → completion lifecycle.
- Added unit tests for valid binding, forged evidence, mismatched owner/profile, malformed plan digest/attempt IDs, and rejection of unbound evidence by the stage store.

## Boundaries

This is a trust-binding capability and persistence gate, not a live worker integration. The general AI team collaboration orchestrator remains report/review-only; no worker is enabled. No live provider API calls, paid usage, persistent database migration, merge, or deployment is authorized.

## Remaining acceptance work

- Exact-head backend unit and CodeQL checks.
- Actual PostgreSQL 16 integration through the store with the new binding.
- Added actual PostgreSQL negative integration cases proving plan digest, attempt ID, checkpoint ID, and assignment-version mismatches roll back with no failed-stage mutation or outbox event.
- The store revalidates the binding against locked PostgreSQL rows; caller-supplied context is never authoritative by itself.
- Lock ordering remains run-first and follows the existing durable stage/failover transaction order.
- The trusted capability is now consumed by the stage store and exercised through actual PostgreSQL. It is not yet wired into the live worker runtime or the report-only `AITeamOrchestrator`; worker activation remains disabled.

## Exact-head CI result

On PR head `8c0e33e1501ea5dc82ce5a2013903032bfb66408`:
- Backend unit tests: 612 passed, 0 failed.
- PostgreSQL 16 migrations 001–026: passed on a fresh disposable CI database.
- Actual PostgreSQL trusted provider failure → orchestrator binding → outbox failover → retry → successful completion: passed.
- Negative PostgreSQL checks for wrong approved plan digest, attempt ID, prior checkpoint ID, and assignment version: all rejected with rollback and no partial failed-stage/outbox writes.
- Existing outbox concurrency, cancellation race, attempt idempotency, lease reclaim, and stale-worker fencing integrations: passed.
- CodeQL Security Analysis: passed.
- Dependency Review: failed with GitHub API `Forbidden` (HTTP 403). Repository owner/admin must investigate Dependency Graph / Dependency Review permissions and policy. Do not disable the workflow.

Phase 135's binding contract and persistence gate are validated. Remaining architecture work is to wire the trusted context through the bounded execution orchestrator/worker while preserving manual activation, cancellation, idempotency, and human approval gates.
