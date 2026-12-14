# Phase 92 — Queue Repository Integration-Test Coverage

## Added coverage
- Simulates two independent repository clients contending for one queued row; the test asserts only one worker receives it.
- Confirms the claim query uses PostgreSQL row locking with `FOR UPDATE SKIP LOCKED`.
- Confirms a running-job cancellation records a request while retaining the active worker lease until the worker reaches a safe boundary.
- Confirms expired-lease recovery uses `SKIP LOCKED`, transitions an eligible job to retry, and records an audit event.
- Confirms an audit-event insertion failure rolls back the associated enqueue transaction.
- Existing tests continue to cover idempotency, stale lease generations, owner-scoped reads, malformed input, and transaction cleanup.

## Test fidelity and limits
- These are deterministic repository tests using a PostgreSQL client/pool fake. The concurrent-claim case models connection-local row locks and skip-locked selection; it is not a substitute for a real PostgreSQL concurrency test.
- No live database, migration, network service, worker, parser, or supervisor is started.
- A staging PostgreSQL rehearsal with separate database connections and concurrent transactions is still required before enabling any worker.
- The worker remains disabled; PR #38 remains Draft and unmerged.
