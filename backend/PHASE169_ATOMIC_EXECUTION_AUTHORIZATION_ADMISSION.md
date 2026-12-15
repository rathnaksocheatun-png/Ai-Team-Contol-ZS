# Phase 169 — Atomic Execution Authorization Admission

Status: transactional admission schema and repository implementation added; actual PostgreSQL integration coverage wired into CI. HTTP confirmation route integration and production activation remain intentionally disabled.

## Added

- `migrations/033_atomic_execution_admission.sql`
  - Owner-scoped durable authorization, unique per execution run.
  - Immutable approval digests, challenge digest, policy version, required safety acknowledgements, entitlement-check timestamp, expiry, and terminal status.
  - Unique admission outbox event per run and authorization.
- `postgres-execution-admission-store.mjs`
  - Uses one checked-out PostgreSQL client and one explicit transaction.
  - Locks the owner-scoped pending run first, then the exact confirmation challenge, then the active Build entitlement.
  - Verifies run expiry, unchanged plan digest, assignment digest, one-time challenge, and current Build entitlement.
  - Consumes the challenge, inserts durable authorization, transitions the run to queued, and inserts the outbox event before one COMMIT.
  - Any failed check or write triggers ROLLBACK; cancellation and admission serialize on the run row.
- `postgres-integration/actual-atomic-admission.mjs`
  - Races two independent admissions against one run/challenge.
  - Asserts exactly one queued transition, one authorization, one outbox event, and a consumed challenge.
  - Asserts a run cancelled before admission retains its challenge and creates no authorization/outbox rows.
- GitHub Actions now executes the test after applying migrations to its disposable PostgreSQL 16 service.

## Security and operational boundaries

This is a repository/store implementation, not yet an end-to-end production feature. The authenticated HTTP confirmation API has not been switched to this admission store, and the existing confirmation-only endpoint must not be treated as queue authorization. Do not activate any worker or scheduler.

Migration 033 is included in the existing disposable CI migration loop only. It has not been applied to any persistent database. No live provider requests, charges, GitHub writes, merge, or deployment were made.

## Remaining before release

1. Wire the authenticated confirmation API to this admission store and remove or disable every legacy queue-admission bypass.
2. Add end-to-end HTTP tests proving the route derives owner/run/plan/assignments from server-side records and returns no success if the atomic transaction rolls back.
3. Ensure the worker claim path requires a matching unexpired admitted authorization and checks owner, run status, plan and assignment digests; revocation must fence claims.
4. Add rollback/fault-injection tests for failures at each transaction write and cancellation-vs-admission races using two PostgreSQL sessions.
5. Run CI and inspect every job result; resolve any failures without bypassing security checks.
6. Complete independent security review, repository confidentiality decision, dependency-review 403 remediation, private artifact storage, provider recovery policy, Design Slide acceptance tests, and payment-provider verification before release.

## Release state

PR remains Draft and unmerged. Worker/scheduler, live providers, payment processing, GitHub write automation, merge, and deployment remain disabled. This phase is not production-ready and does not authorize release.
