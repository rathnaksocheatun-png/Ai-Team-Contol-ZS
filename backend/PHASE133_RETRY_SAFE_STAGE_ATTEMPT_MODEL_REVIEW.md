# Phase 133 — Retry-Safe Stage Attempt Model Review

## Result: do not connect automatic failover to the AI team orchestrator yet

Phase 132 now separates a failed provider attempt from the prior successful checkpoint and has an actual PostgreSQL integration test. A further source review found that the current stage ledger is not yet able to resume the same logical stage safely after failover.

## Current blocker

- `task_execution_stages` has one row per `(execution_run_id, stage_id)` and one row per sequence number.
- `claimStage` only allows a stage when every earlier sequence is `completed`.
- Phase 132 records a provider attempt as `failed`.
- The failover outbox can switch the role's active profile, but the failed stage remains failed and blocks every later sequence.
- There is no explicit durable link between a failed attempt and a new attempt for the same logical stage.
- `attempt_count` currently counts worker lease claims, not distinct provider attempts. It must not be treated as a complete provider retry history.

Therefore, the system can safely record and apply a temporary provider assignment change, but it cannot yet safely resume the failed work. Connecting the AI Team Orchestrator now would risk a stuck run or unsafe reuse of a stale stage/lease.

## Required design

Introduce an append-only stage-attempt ledger or equivalent normalized model:
- A logical stage has a stable identity and sequence.
- Each provider execution attempt has its own attempt ID, attempt number, provider profile, billing mode, status, lease/fencing token, timestamps and sanitized result reference/digest.
- A failed attempt remains immutable and is never rewritten as successful.
- A retry is a new attempt linked to the failed attempt and the same logical stage.
- A retry can only be created after the outbox event is processed, the new active assignment is verified, and the exact task approval/plan binding remains valid.
- The retry must use the new active provider profile and exactly the same explicit billing mode.
- Earlier logical stages must be complete before a later logical stage can run; a failed attempt does not block its own authorized retry, but does block progression to later logical stages until one attempt succeeds.
- Cancellation, stale leases, duplicate delivery and worker fencing must apply to attempts as well as logical stages.
- Retry budgets must distinguish provider failover attempts from infrastructure/worker lease reclaims.
- Preserve append-only audit records for every attempt and provider assignment transition.

## Test matrix required

1. A genuine adapter-origin rate limit creates a failed attempt and outbox event, not a completed result.
2. A successful outbox consume changes the assignment exactly once.
3. Retry creation links to the failed attempt and uses the substitute profile in the same billing mode.
4. Duplicate retry requests create no duplicate attempt.
5. A second rate limit on the substitute provider is handled only within an explicit bounded failover policy; never loop indefinitely.
6. Successful retry completes the logical stage and unblocks the next logical stage.
7. Failed retry remains failed and keeps later logical stages blocked.
8. Cancellation racing with retry creation prevents the retry.
9. Stale lease and worker fencing cannot complete a superseded attempt.
10. All tests run against real PostgreSQL independent connections and the actual Node.js stores.

## Boundaries

No provider API calls, real credentials, paid usage, persistent database migration, Railway, worker activation, merge, or deployment. Keep PR #38 Draft and unmerged.

## Exit

Phase 133 is a design gate. Implement the retry-safe attempt model before wiring failover into `AITeamOrchestrator` or enabling any worker execution.


## Phase 133 implementation started

Migration proposal `026_durable_stage_attempt_ledger.sql` has been added:
- Creates an owner-scoped `task_execution_stage_attempts` ledger separate from logical stages.
- Records provider profile, explicit billing mode, attempt kind (`initial`, `provider_failover`, `lease_reclaim`), retry lineage, idempotency key, lease, terminal status, sanitized result/checkpoint fields, and provider failure evidence reference.
- Enforces per-stage attempt numbering and owner-scoped foreign keys.
- Adds an outbox `failed_attempt_id` binding so an event identifies the precise failed attempt rather than only the logical stage.
- Adds a database trigger that prevents mutation/deletion of terminal attempts and prevents changing attempt identity while a lease is running.
- Updated migration catalog review to include migration 026.
- Disposable PostgreSQL seed now includes failed and running attempt fixtures and checks terminal-attempt immutability.

The durable ledger is a schema foundation only. Full retry creation, provider assignment selection at claim time, retry-budget accounting, and actual concurrent retry tests remain unimplemented. Do not enable the worker or connect the orchestrator until those are complete and exact-head CI passes.
