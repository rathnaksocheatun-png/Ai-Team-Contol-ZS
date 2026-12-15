# Phase 127 — Real PostgreSQL Concurrency Validation Plan

## Current verified baseline
- Phase 126 commit: 7dfbb752515aa149a8bcf1acccdd0770091261d1.
- Backend Tests: passed on this exact commit.
- CodeQL: passed on this exact commit.
- Dependency Review: failed; the repository workflow has repeatedly received GitHub API Forbidden.
- PR #38 remains open and Draft.
- No PostgreSQL service or database URL is currently configured for the backend test workflow.
- Backend package currently runs Node's built-in test runner and has no declared PostgreSQL client dependency.

## Why a real database test is required
Fake-pool tests validate application branching and SQL intent but do not exercise PostgreSQL's actual row locks, foreign-key lock interactions, transaction isolation, unique constraints, rollback behavior, or deadlock detection. Migrations 020–022 must remain proposals until a disposable database rehearsal passes.

## Proposed isolated test environment
1. Add a dedicated CI job with a disposable PostgreSQL service container. Do not point it at Railway, a developer database, or any persistent environment.
2. Use a short-lived CI-only database and a least-privilege test role. Never expose production credentials or provider API keys to this job.
3. Pin the PostgreSQL major version and record it in test output.
4. Create a minimal schema fixture matching prerequisite columns and unique constraints from reviewed migrations, or replay the complete prerequisite migration chain if the migration runner supports it safely.
5. Apply 020, 021, and 022 only inside this disposable job. Assert all constraints, foreign keys, indexes, and expected columns exist.
6. Use at least two independent PostgreSQL connections and explicit barriers to race stage completion, outbox processing, and cancellation.
7. Assert final database state, not merely returned method values.

## Required concurrency cases
- Stage completion and outbox intent insert commit together, or both roll back.
- Two consumers processing the same pending event result in one assignment transition and one audit event; the second sees a terminal event.
- Cancellation and outbox processing serialize through the execution-run lock; a cancelled run cannot switch providers.
- Stale assignment version does not mutate the assignment or append a failover audit event.
- Invalid owner/run/stage/checkpoint/profile combinations fail through owner-scoped constraints and queries.
- A forced error between assignment update, audit insert, and outbox status update rolls back all three.
- A deliberately induced deadlock/serialization failure is surfaced as a transaction failure; automatic retry is not added until idempotency and error classification are explicitly tested.

## Important orchestration gap
The current completeStage method accepts a failoverIntent supplied by its caller and validates its shape, but it does not independently prove that a provider adapter returned a typed rate-limit/quota error. Before runtime integration, a trusted orchestrator must bind the intent to a sanitized, durable provider-failure record and the approved task plan. Authentication, billing, malformed response, timeout ambiguity, cancellation, and arbitrary application errors must never create a failover intent.

## Test implementation constraints
- Do not add a live database URL to repository files or chat.
- Use CI service credentials generated for the disposable job only.
- Do not apply these migrations to a persistent database.
- Do not enable the execution worker, scheduler, provider API calls, paid usage, GitHub write execution, merge, or deployment.
- Keep PR #38 Draft and unmerged.

## Exit criteria
The phase is not complete until the disposable PostgreSQL job passes all migration and concurrency cases on the exact commit, Backend Tests and CodeQL pass on that exact commit, and Dependency Review's Forbidden failure is resolved through repository configuration rather than by disabling the check.