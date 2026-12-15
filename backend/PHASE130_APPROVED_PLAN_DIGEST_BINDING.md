# Phase 130 — Approved Task Plan Digest Binding for Provider Failover

## Implemented
- Migration 024 adds `approval_id` and `approved_plan_sha256` to failover outbox records, requires the pair to be present together, validates the SHA-256 format, and adds a restrictive FK to `task_approvals`.
- Before a failover outbox is created, `PostgresExecutionStageStore.completeStage` locks and verifies the exact task, execution run, and approval for the same owner.
- The approval must be unexpired, not invalidated, and match the execution run's GitHub account, repository ID, and plan digest.
- The task and execution-run plan digests must match the approved digest; task status must remain approved, queued, or running.
- The outbox stores the exact approval ID and approved plan digest used by the transaction.
- Before processing an outbox event, the consumer revalidates the approval, task digest, run digest, repository/account binding, expiry, and invalidation state. Missing or stale approval binding fails closed before assignment mutation.
- Migration catalog review and tests include migration 024.

## Tests added or updated
- Stage completion cannot enqueue failover without an active approval for the exact task and plan.
- Successful enqueue records the exact approval ID and SHA-256 digest.
- Existing source-profile and billing-mode mismatch tests still require rollback.
- Outbox consumer rejects expired, invalidated, or changed approval bindings before changing provider assignments.

## Safety and limitations
- This binds failover to the currently valid approval record and immutable plan digest. It does not yet implement the disposable PostgreSQL migration/concurrency rehearsal from Phase 127.
- A long-running task whose approval expires or is invalidated will no longer be eligible for a new failover event; the worker must stop or request a fresh explicit approval through a separate safe workflow.
- Migrations 020–024 remain proposals and have not been applied to any database.
- No provider API calls, paid usage, worker activation, merge, or deployment occurred.
- Dependency Review remains an external GitHub `Forbidden` issue; do not disable the check.

## Exit state
Phase 130 is ready for exact-head CI verification. Real failover remains disabled pending CI/security review and disposable PostgreSQL validation.

PR #38 remains Draft and unmerged; base branch is unchanged.