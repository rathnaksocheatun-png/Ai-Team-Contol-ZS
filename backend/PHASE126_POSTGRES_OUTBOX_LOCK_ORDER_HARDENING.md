# Phase 126 — PostgreSQL Outbox Lock-Order Hardening

## Status
Implementation and fake-pool test updates are committed. This phase is not validated by GitHub Actions or real PostgreSQL.

## Finding
The stage completion path locks the execution run before the stage row and inserts a failover outbox event in the same transaction. The outbox consumer previously locked the outbox event first and then locked the execution run. That inverted lock order can deadlock when completion/cancellation and outbox consumption overlap.

## Change
- The consumer first reads the event's run/user scope without a row lock.
- It then locks the owning execution run.
- It then locks and re-reads the outbox row using the exact event/run/user scope.
- It rechecks terminal event status after acquiring the lock.
- This aligns the consumer with the run-first ordering used by stage completion and cancellation.
- Replay fixtures now include the event scope and active run state; tests assert run locking precedes outbox row locking.

## Boundaries
- This is a lock-order mitigation, not proof that every transaction path is deadlock-free.
- PostgreSQL may still report deadlocks for other lock cycles; callers must handle transaction rollback safely and retry only operations proven idempotent.
- Fake-pool tests cannot verify actual PostgreSQL row-lock behavior, FK lock interactions, isolation levels, or deadlock detection.
- No live PostgreSQL instance was connected; no migration was applied.
- No provider API calls, paid usage, scheduler, worker activation, GitHub execution, merge, or deployment occurred.

## Required validation
1. Run backend unit tests and CodeQL on the exact commit.
2. Rehearse migrations 020–022 on a disposable PostgreSQL database.
3. Use two or more independent PostgreSQL connections to race stage completion, outbox processing, and cancellation.
4. Verify that duplicate outbox delivery is idempotent, cancellation prevents switching, and stale assignment versions remain safely pending for explicit reconciliation.
5. Capture PostgreSQL version, isolation level, test results, and any deadlock/serialization failures.

## Repository review
PR #38 must remain Draft and unmerged. The repository is public; its owner should review visibility before adding private information or secrets.
