# Phase 93 — Real PostgreSQL Concurrency Test Plan

## Status

Planning and safety specification only. This phase does **not** execute tests against PostgreSQL and does not add a database dependency.

Verified repository conditions at preparation time:
- The backend package has no declared PostgreSQL client dependency.
- The queue repository accepts a PostgreSQL-compatible pool, but current queue tests use deterministic fakes.
- Migration 018 references `app_users`, created by the initial schema migration.
- No dedicated disposable PostgreSQL test database or test connection is configured in this repository.

## Objective

Define the minimum genuine database integration rehearsal needed before any Office processing worker can be enabled. The rehearsal must use PostgreSQL itself, separate physical connections, and overlapping transactions. A fake pool or simulated lock is useful for unit tests but is not evidence of PostgreSQL locking behavior.

## Hard safety gates

1. Run only against a newly created, disposable test database owned for this test. Never point the test at production, staging, a shared development database, or a database whose contents are not disposable.
2. Do not place connection strings, passwords, certificates, or tokens in source control, issue text, logs, or chat. Supply the connection string only through a protected local/CI environment variable after an authorized account owner has configured the isolated test database.
3. Before running, verify the target database identity and require an explicit opt-in flag such as `RUN_POSTGRES_INTEGRATION_TESTS=1`. If either is absent, skip without connecting.
4. The test harness must refuse a database not explicitly designated as disposable. It must never drop a database, truncate arbitrary tables, or clean data outside its uniquely named test schema.
5. Use separate pool connections for concurrent actors. Set a per-test schema/search path on every connection, and ensure all test objects are confined to that schema. Drop only that exact schema after successful ownership verification; if cleanup cannot be proven safe, leave it for manual cleanup and report the schema name.
6. Do not run automatically against a deployment database or as part of the staging/production deploy workflow.
7. No billing, hosted database provisioning, migration application to a real environment, worker enablement, or deployment is authorized by this plan.

## Required test fixture

- A dedicated disposable PostgreSQL database or a trusted isolated test service.
- A maintained PostgreSQL driver pinned in the package manifest and lockfile, added only after dependency and supply-chain review.
- A harness that opens at least two independent PostgreSQL connections and verifies their backend process IDs differ.
- A unique per-run schema and explicit `search_path` on every connection.
- Minimal prerequisite schema for `app_users`, followed by migration 018 applied inside the isolated schema. Do not replay unrelated production migrations.
- Deterministic fixture users and jobs created only inside the test schema.
- Bounded statement and lock timeouts; bounded test duration; guaranteed pool shutdown.
- Redacted failure output: SQLSTATE and safe test label only, never connection configuration or row payloads containing user data.

## Required real-database scenarios

### 1. Concurrent claims
Create one eligible queued job. Start two independent transactions/connections and invoke `claimNext` concurrently. Assert exactly one worker receives the job, attempt count increments once, lease generation increments once, and exactly one claim event is committed.

Repeat with multiple queued jobs to confirm workers can claim distinct jobs without blocking unnecessarily.

### 2. Concurrent idempotent enqueue
Issue the same owner/key/request concurrently from separate connections. Assert one row is created and the other request reuses the same job. Then race a request with the same owner/key but a different digest; assert a deterministic conflict and no second job.

### 3. Atomic state and audit event
Force an audit-event insert failure within a transaction. Assert the corresponding job state change is rolled back and no partial event/job mutation remains.

### 4. Lease fencing
Claim and start a job, expire or recover its lease, then claim it with a new worker/generation. Assert the former worker cannot heartbeat, complete, or fail the new lease, even if a worker identifier is reused.

### 5. Expired lease recovery
Create expired and non-expired leases. Run recovery concurrently from separate connections. Assert each expired job is recovered at most once, non-expired jobs remain untouched, attempts respect the configured budget, and audit events match committed transitions.

### 6. Owner isolation and cancellation
Verify one owner cannot read or cancel another owner's job. Verify cancellation of a running job records a request without stealing its active lease, and the worker observes cancellation at a safe boundary.

## Acceptance criteria

- Every concurrency scenario uses at least two verified, independent PostgreSQL connections.
- Tests assert committed database state, not only mocked SQL strings or method return values.
- Repeated runs do not produce duplicate claims, duplicate idempotent jobs, or inconsistent audit history.
- Lock/statement timeouts fail clearly without hanging the suite.
- Test schema isolation and cleanup are verified.
- The exact commit tested and the PostgreSQL server version are recorded in CI output, without secrets.
- Unit tests and real integration tests are reported separately. A skipped integration suite is never reported as passed.

## Not implemented by this phase

- PostgreSQL driver/dependency or lockfile changes.
- A real PostgreSQL service or database.
- Integration test executable or CI service container.
- Applying migrations to any database.
- Runtime wiring, scheduler, worker, parser supervisor, uploads, or Design Slide generation.
- Any change to PR base, PR draft status, merge, or deployment.

## Next phase

Phase 94 should review migration ordering and schema compatibility, then implement the isolated integration-test harness only after a safe disposable PostgreSQL environment and reviewed driver dependency are available.
