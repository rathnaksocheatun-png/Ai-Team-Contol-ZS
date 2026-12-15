# Phase 149 — Database-enforced Whole-run Completion Barrier

Status: implemented in the PostgreSQL queue store; exact-head CI validation pending.

## Risk closed

Before this phase, the queue store's `finish({ success: true })` accepted a successful handler result without independently checking whether the durable execution-stage ledger had completed. A handler wired at the wrong lifecycle boundary could therefore mark a multi-stage run completed too early.

## Change

- Successful queue-run completion now requires at least one durable stage row for the exact execution run and owner.
- The database update succeeds only when no stage for that run/owner has a status other than `completed`.
- The existing live queue lease and worker-ID fencing remain mandatory.
- Failure/retry and cancellation transitions retain their existing behavior; the all-stages-completed predicate applies only to success.
- The owner predicate is included in both stage subqueries so another user's stage rows cannot satisfy or block this run's completion check.

## Tests

- Added a queue-store test asserting the non-empty stage requirement, no-incomplete-stage condition, owner scope, and preservation of the success-only guard.
- Existing tests continue to cover queue lease fencing, bounded retry/backoff, and cancellation.
- Backend unit and PostgreSQL integration CI must pass on the exact final commit before this phase is called validated.

## Scope and safety

This is a persistence-level completion barrier, not a whole-run orchestrator. It prevents false success if a handler returns early, but does not yet implement ordered stage execution, provider calls, trusted failover binding, outbox processing, or resume behavior.

Worker and scheduler remain disabled. No provider API calls, paid usage, persistent migration, GitHub execution writes, merge, or deployment are authorized.
