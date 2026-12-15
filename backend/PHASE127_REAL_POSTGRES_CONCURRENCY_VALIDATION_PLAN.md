# Phase 127 — Real PostgreSQL Concurrency Validation

## Executed disposable CI validation

- PostgreSQL major version: 16.
- CI workflow run: 49498943201.
- Tested commit: a446fdf4c734ddd77a078c160e461782b578c68f.
- Backend unit tests: 601 passed, 0 failed.
- PostgreSQL integration job: passed.
- All migrations 001–024 were applied in lexical order to a fresh, disposable PostgreSQL 16 service database.
- Migration 020 was corrected before this run: the composite unique constraint on `task_execution_runs(id,user_id)` already exists from migration 010, so migration 020 must not attempt to create it a second time.
- Seeded synthetic owner, GitHub account, task, approval, encrypted-secret metadata, provider profiles, execution run, assignment, completed stage/checkpoint, and approved-plan failover outbox records.
- Database assertions passed for owner-scoped execution-run uniqueness, stage/checkpoint integrity, approval foreign key, and cross-owner assignment rejection.
- Two independent PostgreSQL sessions concurrently attempted delivery of the same pending outbox event while following the run-then-outbox lock order. The final state contained one assignment version transition, one failover audit event, and one processed outbox event.
- No Railway or persistent database was used. No provider API keys or provider calls were involved.

## What this validation proves

- The complete migration chain 001–024 can be applied to a clean PostgreSQL 16 database.
- The exercised schema constraints and synthetic fixture relationships are accepted by PostgreSQL.
- The SQL-level duplicate-delivery race using independent sessions serialized as expected for the tested run-then-outbox lock order.

## Remaining gaps — phase is not complete

This is a real PostgreSQL migration and SQL concurrency smoke test, not yet an end-to-end test of the Node.js store implementations against PostgreSQL.

Still required:
1. Invoke `PostgresExecutionStageStore` and `PostgresProviderFailoverStore` against real independent PostgreSQL connections, rather than fake pools or hand-written SQL.
2. Race stage completion against outbox consumption and cancellation using the actual store methods.
3. Verify stale assignment versions, owner isolation, rollback after injected mid-transaction failures, and duplicate event delivery through the production store methods.
4. Test lock timeout/deadlock behavior and ensure failures are surfaced without unsafe automatic retry.
5. Bind adapter-trusted failure evidence to the approved plan, run, stage, checkpoint, assignment version, owner, and billing mode through the trusted orchestrator.

## CI and repository state at the tested commit

- Backend Tests including PostgreSQL integration: passed.
- CodeQL: was still running when this note was prepared; verify the exact head before declaring security CI green.
- Dependency Review: failed with GitHub API Forbidden. Do not disable the workflow to hide this failure.
- PR #38 remains open and Draft, base branch unchanged, and unmerged.

## Safety constraints

- Migrations 020–024 remain proposals; they were applied only to the disposable CI database.
- Do not use Railway or any persistent database for this test.
- Do not enable the worker, scheduler, provider API calls, paid usage, GitHub write execution, merge, or deployment.
- Keep PR #38 Draft and unmerged until all review gates pass.
