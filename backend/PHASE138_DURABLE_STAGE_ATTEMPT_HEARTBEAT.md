# Phase 138 — Durable Stage Attempt Heartbeat

Status: implementation proposal in PR #38; not production-ready.

## Implementation

- Added `renewStageAttemptLease()` to `PostgresExecutionStageStore`.
- The method validates run, owner, stage, attempt, worker ID, lease token, and explicit provider assignment.
- It locks records in the shared order: execution run → logical stage → durable attempt → provider assignment.
- The run must still be active and unexpired. Cancellation therefore fences heartbeat renewal.
- Both the attempt lease and logical-stage lease are renewed in one transaction and committed together.
- PostgreSQL `now()` is the only clock used for lease validity and expiry calculation. No application-host clock comparison is used.
- New expiry is capped at the execution run's `expires_at`; heartbeat cannot extend a run beyond its own lifetime.
- An expired, superseded, mismatched, or wrong-owner attempt cannot be revived.
- The existing attempt terminal-transition trigger permits only lease-expiry renewal while an attempt remains running; identity, worker, fencing token, result, failure evidence, and checkpoint remain immutable.

## Validation added

- Unit tests cover successful atomic renewal, cancellation rejection, and expired/mismatched attempt rejection.
- PostgreSQL integration confirms both lease clocks are renewed to the same database-generated expiry.
- Cancellation-race integration now races heartbeat alongside completion and lease reclaim while the run is being cancelled.
- All integration runs use disposable PostgreSQL 16 in CI only.

## Safety boundaries

- No worker activation, scheduler activation, persistent database migration, provider API call, or paid provider usage.
- No PR merge or deployment is authorized.
- PR #38 remains Draft and unmerged.

## Remaining work

- Add heartbeat cadence / worker supervision contract and bounded whole-run orchestration.
- Verify worker fencing under process restart and heartbeat-vs-completion concurrency.
- Ensure every production execution path uses the durable attempt API; no legacy bypass.
- Resolve Dependency Review GitHub API Forbidden without disabling the check.
