# Phase 134 — Concurrency and Retry Security

Status: implementation and CI validation passed on commit `8032e65cf68c7d772de309ef3a1360b31eb3e435`.

## Changes

### Idempotent attempt claim
- Repeated claim with the same owner-scoped idempotency key returns the same still-live attempt only when run, stage, and worker identity match.
- Reusing the key from another worker, stage, run, or terminal/expired attempt is rejected.
- A separate fresh idempotency key cannot create another attempt while the prior attempt lease remains live.
- Lease validity is evaluated by PostgreSQL `now()`, not the application host clock.

### Lease reclaim and stale-worker fencing
- An expired running attempt is transitioned to immutable `abandoned` before a new attempt is created.
- The new attempt has a fresh ID and lease token, a monotonically increasing attempt number, and `attempt_kind='lease_reclaim'`.
- The new attempt records `retry_of_attempt_id` to preserve audit lineage.
- Completion requires the current running attempt ID, worker, lease token, unexpired database lease, active run, and unchanged provider assignment. A reclaimed worker cannot complete using its former token.

### Cancellation
- Cancellation still locks the execution run first.
- It now transitions all active durable attempts to terminal `cancelled` before cancelling logical stages, clearing worker and lease fields and retaining audit history.
- Attempt completion and cancellation serialize on the same run lock; cancellation cannot leave an attempt running after its logical stage is cancelled.

## Tests added
- Unit tests for duplicate idempotent replay, cross-worker key replay rejection, live concurrent claim rejection, and cancellation update order.
- Real PostgreSQL 16 integration test with independent pool connections for concurrent same-key claims, duplicate replay, live lease exclusion, expired lease reclaim, old-worker fencing, and successful completion of the reclaimed attempt.
- Updated real PostgreSQL cancellation race to use the durable attempt API and verify both attempt and logical stage become cancelled without a checkpoint.

## Safety boundaries
- No live provider API calls or paid usage.
- No persistent database migrations; CI uses disposable PostgreSQL only.
- Worker remains disabled.
- No merge or deployment.
- PR #38 remains Draft and unmerged.
- The repository is currently Public; owner/trusted adult review is required before adding secrets or sensitive project information.

## Exact-head CI result

On PR head `8032e65cf68c7d772de309ef3a1360b31eb3e435`:
- Backend unit tests: 608 passed, 0 failed.
- PostgreSQL 16: all migrations 001–026 applied successfully to the disposable CI database.
- Actual store integration: duplicate outbox delivery, durable attempt cancellation race, idempotency/concurrent claims, natural lease expiry/reclaim, stale-worker fencing, successful reclaimed completion, and trusted failure → failover → retry → completion all passed.
- CodeQL Security Analysis: passed.
- Dependency Review: failed with GitHub API `Forbidden` (HTTP 403) at the dependency-review endpoint. Repository owner/admin must review Dependency Graph / Dependency Review permissions and repository configuration. Do not disable the workflow to mask this result.

Phase 134 implementation and its listed acceptance tests are complete. Remaining architecture work includes the trusted orchestrator evidence boundary, broader repeated-provider-failover and recovery budgets, and full runtime integration. No worker activation, live provider calls, persistent database migrations, PR merge, or deployment is authorized.
