# Phase 173 — Claim and Authorization Revocation Concurrency

Status: disposable PostgreSQL concurrency coverage added. Exact-head CI validation is pending.

## Goal

Prove that a durable authorization cannot be revoked concurrently with worker claim in a way that leaves an unauthorized worker able to continue. The required lock order is run → authorization.

## Test added

- Added a real PostgreSQL test that races `claimNext()` against authorization revocation using independent database sessions.
- The test revocation transaction locks the owner-scoped run first, then the matching authorization row, updates authorization to `revoked`, and commits.
- If claim wins, the subsequent worker heartbeat must observe the revocation and cancel the run.
- If revocation wins, the claim must not obtain a lease; a subsequent claim fails the queued run closed.
- In both outcomes, the authorization ends revoked and the run ends in a non-executable terminal state (`cancelled` or `failed`).

## Locking rule

Any future authorization revocation, suspension, or policy invalidation operation must lock the owner-scoped execution run before locking its authorization row. An authorization-first writer would violate the shared worker lock order and could introduce deadlocks or ambiguous claim/revoke outcomes.

## Safety

- The test uses only the disposable PostgreSQL CI database.
- No production authorization was revoked.
- Worker and scheduler remain disabled.
- No provider calls, paid usage, GitHub writes, persistent migration, merge, or deployment occurred.
