# Phase 132 — Separate Failed Provider Attempt from Safe Checkpoint

## Implemented

- Added migration 025, `025_failover_failed_stage_binding.sql`, to give each failover outbox event a separate optional `failed_stage_id` owner-scoped FK. Existing/legacy rows may keep NULL, but the consumer fails closed for pending events without a failed-stage binding.
- Added `PostgresExecutionStageStore.failStageWithProviderEvidence`.
  - Requires module-private evidence created from a genuine provider-adapter rate-limit/quota response.
  - Locks the run first, then verifies the exact active task approval, task/run/approval plan digest, GitHub account and repository.
  - Verifies the currently claimed stage, worker, lease, owner, role, source provider profile and explicit billing mode.
  - Verifies the active provider assignment and expected version.
  - Requires an earlier completed checkpoint for the same run, owner, role and source provider profile.
  - Marks the attempted stage `failed` and clears its lease without creating result data or a checkpoint.
  - Inserts an outbox event referencing the earlier safe checkpoint and separately records the failed stage ID in the same transaction.
  - If any condition fails, the transaction rolls back; if there is no prior safe checkpoint, no outbox event is created.
- Updated `PostgresProviderFailoverStore.processOutboxEvent` to verify the completed checkpoint and failed attempt independently. The evidence must match the failed stage and current active assignment, not the checkpoint stage.
- Updated migration catalog review and tests for migration 025.
- Removed the unsafe failover-intent path from `completeStage`. Successful completion now only represents successful stage output; provider failures must use the separate failure transition.
- Added unit tests for the new transition and for rejecting failure-as-completion.
- Added a disposable PostgreSQL integration fixture that uses a synthetic adapter-origin 429, exercises both actual store implementations, and asserts the failed attempt stays failed with no checkpoint while the prior checkpoint is reused and one assignment/audit transition is applied.

## Required CI verification

The following must pass on the exact latest PR head:
1. Backend unit tests.
2. Apply migrations 001–025 on a fresh disposable PostgreSQL 16 service.
3. Existing actual store outbox concurrency and cancellation races.
4. Actual trusted provider failure boundary and failover integration test.
5. CodeQL.
6. Dependency Review must be investigated separately; do not disable it if GitHub reports Forbidden.

## Boundaries

- No live provider API calls. The 429 is synthetic and produced by a test adapter.
- No real provider credentials or paid usage.
- No Railway or persistent database; migration 025 is only rehearsed in disposable CI.
- No worker/scheduler activation.
- No PR merge or deployment; PR #38 remains Draft and unmerged.


## Exact-head CI result

Verified on PR #38 head `e3d25fb781c260507955b3965061c726bea42eb4`:
- Backend unit tests: 600 passed, 0 failed.
- PostgreSQL integration job: passed.
- Migrations 001–025 applied successfully to a fresh disposable PostgreSQL 16 service.
- Actual failover outbox duplicate-delivery test: passed.
- Actual stage-completion/cancellation race: passed.
- Actual trusted provider failure boundary test: passed. The synthetic adapter-origin 429 caused the claimed attempt to be recorded as failed without a new checkpoint; the outbox reused the prior safe checkpoint and the actual consumer applied exactly one assignment transition/audit event.
- CodeQL was still running at the time this note was updated; recheck exact head before declaring it passed.
- Dependency Review failed with GitHub API `Forbidden` on the dependency-review endpoint. Do not disable the workflow; repository owner/admin should check Dependency Graph / Dependency Review availability and policy.
- PR #38 remains Open/Draft/Unmerged, base `phase-35-worker-runtime-integration`.

