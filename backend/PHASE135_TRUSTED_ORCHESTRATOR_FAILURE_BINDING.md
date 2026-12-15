# Phase 135 — Trusted Orchestrator Failure Binding

Status: implementation started; exact-head CI and PostgreSQL integration are pending.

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
- Add negative integration cases proving task/plan, attempt, checkpoint, assignment-version, and next-provider mismatches roll back with no failed-stage mutation or outbox event.
- Review lock ordering and ensure no user-supplied context is treated as authoritative.
- Dependency Review remains a repository-level HTTP 403 issue for owner/admin investigation.
