# Phase 137 — Provider Failover Budget & Legacy Execution Path Lockdown

Status: implementation proposal in PR #38; not production-ready.

## Changes

### 1. Separate provider failover budget
- Migration 028 adds `max_provider_failovers` and `provider_failover_count` to each logical stage.
- The configured failover budget is bounded from 0 to 4; the default is one provider-family substitution.
- A successful `provider_failover` attempt increments only the provider failover counter.
- A `lease_reclaim` attempt does not increment the provider failover counter.
- The existing `max_attempts` still caps total durable attempts, so repeated lease loss cannot create an unbounded retry loop.
- Both counters are updated in the same transaction as the attempt and logical-stage claim.
- A failed attempt cannot switch providers after its failover budget is exhausted, even if the total attempt count has remaining capacity.
- Billing mode remains fixed by the durable role assignment; this phase does not add cross-mode switching.

### 2. Legacy execution path lockdown
- `claimStage()` is disabled and rejects before database access.
- `completeStage()` is disabled and rejects before database access.
- New execution must use `claimStageAttempt()` and `completeStageAttempt()`, preserving attempt lineage, idempotency, worker lease fencing, and atomic checkpoint completion.
- Provider failures must continue to use `failStageWithProviderEvidence()` with trusted adapter evidence and a trusted orchestrator binding.
- This prevents legacy logical-stage methods from bypassing the durable attempt ledger.

### 3. Tests
- Unit tests cover the separate failover budget, the fact that lease reclaim does not consume it, and the legacy API rejection.
- PostgreSQL integration verifies that actual lease reclaim leaves provider failover count at zero.
- The real provider failure/outbox/retry integration verifies that one provider substitution increments the failover count exactly once.
- Migration catalog review includes migration 028 and verifies its constraints.

## Operational boundaries
- Migration 028 is applied only to disposable PostgreSQL in CI; it has not been applied to a persistent database.
- No production worker or scheduler is enabled.
- No provider API calls or paid usage are initiated by these tests.
- No PR merge or deployment is authorized.
- PR #38 remains Draft and unmerged.

## Remaining work
- Complete a codebase-wide audit for any caller still using the legacy methods before enabling a worker.
- Wire the durable attempt store, provider gateway, and failover outbox into a bounded whole-run orchestrator.
- Add a durable stage-attempt heartbeat and prove heartbeat/cancellation/expiry races using actual PostgreSQL.
- Verify owner-scoped backup selection, return-to-preferred recovery, and failover budget behavior across process restarts.
- Resolve the GitHub Dependency Review API Forbidden failure without disabling the check.
