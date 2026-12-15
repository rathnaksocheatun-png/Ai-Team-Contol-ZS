# Phase 170 — Authenticated Confirmation API Uses Atomic Admission

Status: API layer and production runtime composition use the atomic admission store. Worker authorization is implemented in Phase 171; exact-head CI remains the validation gate.

## Changes

- `createExecutionConfirmationApi` now requires an `admissionStore.admit()` dependency. Construction fails closed if it is missing.
- The confirmation handler derives the owner from the authenticated request and reloads the run through the owner-scoped run store.
- It ignores client-supplied assignments and computes the assignment digest from the server-stored run.
- It hashes the one-time challenge before passing it to the atomic admission store.
- It requires both explicit safety acknowledgements and an active Build entitlement check.
- A successful response means the run is queued, not executing. The response explicitly keeps provider calls and GitHub writes disabled and reports `executionStarted: false`.
- Unit tests verify the atomic store is mandatory, assignment data is server-derived, challenge hashing is applied, and entitlement failures deny access.
- The PostgreSQL integration test now races concurrent requests through the confirmation API and the real admission store, rather than calling the store alone.

## Remaining integration work

- Production runtime now injects the PostgreSQL admission store and authoritative Build entitlement reader.
- Legacy queue admission is disabled, and Phase 171 enforces durable admitted authorization at worker claim, heartbeat, and finish.
- Add actual HTTP-server integration tests for origin, CSRF, authentication, owner isolation, transaction rollback, and response semantics.
- Add failure injection at each transactional write and race cancellation against admission using two independent PostgreSQL sessions.

## Safety

No worker or scheduler was activated. Queue admission alone does not run AI. No provider calls, charges, GitHub writes, persistent database migration, merge, or deployment were performed. Migration 033 remains limited to disposable CI until separately approved.
