# Phase 168 — Real PostgreSQL Authorization Concurrency Tests

Status: integration coverage added; CI execution is pending. This phase does not implement atomic authorization admission.

## Changes

- Added `postgres-integration/actual-authorization-concurrency.mjs`.
- Added the script to the existing PostgreSQL 16 integration job in `.github/workflows/backend-tests.yml`.
- Uses the existing disposable CI database and actual `PostgresExecutionConfirmationStore` and `PostgresExecutionQueueStore` implementations.
- No production database, live provider, paid request, GitHub write API, worker, merge, or deployment is invoked by the test.

## Assertions

1. Two independent concurrent challenge-consumption attempts produce exactly one successful consume.
2. A mismatched owner cannot consume another owner's challenge.
3. Two concurrent queue admissions for one pending run produce exactly one queued transition.
4. The current split transaction boundary is characterized: after challenge consumption commits, cancellation can win before queue admission; the queue transition then fails while the challenge remains consumed. The test asserts this known gap rather than masking it.

## Important interpretation

Passing this test does **not** mean atomic authorization admission is implemented. It proves selected existing concurrency properties and deliberately reproduces the known challenge-consumption/queue-admission gap. The required fix remains a single transaction that locks the owner-scoped run, validates and consumes the challenge, creates durable authorization, transitions the run, and inserts an outbox event together.

Until that transaction and its real-PostgreSQL tests exist:
- Keep the production execution verifier fail-closed.
- Keep worker/scheduler activation disabled.
- Do not apply migrations to a persistent database.
- Do not make provider calls, charges, GitHub writes, merges, or deployments.

## Verification state

The test script and workflow wiring were fetched back from the target branch and verified after commit. The GitHub Actions workflow-runs query returned no run for the latest commit at the time of this record. Therefore no PostgreSQL integration result is claimed yet.
