# Phase 197 — Approval Lifecycle Hardening

Status: implementation started on `phase-197-approval-lifecycle-hardening`. Changes are limited to the approval storage lifecycle and focused unit coverage.

## Implemented in this phase branch

- When an owner-bound approval is presented for consumption after its expiry, the PostgreSQL store now transitions the still-approved record to `expired` inside the same transaction.
- The expiry transition writes an `expired` audit event with bounded, non-secret metadata.
- The consume attempt returns `false`; an expired approval is never consumed or authorized.
- A focused unit test verifies the status transition and the corresponding audit event.

## Remaining validation

- Run the complete backend Node test suite on the exact branch head.
- Add disposable-PostgreSQL integration coverage for concurrent consume attempts and expiry/revocation races. The existing unit fixture is not a substitute for a real PostgreSQL row-lock test.
- Review event retention and idempotency behavior before considering this lifecycle complete.

## Safety boundary

- No migration was applied to a persistent database.
- No GitHub write adapter, provider calls, paid usage, worker, or scheduler is enabled.
- No changes to workflow permissions.
- PR #46 remains open and in Draft; this branch is based on its exact head commit and does not merge it.
- No merge or deployment is performed by automation.
