# Phase 197 — Approval Lifecycle Hardening

Status: implementation and exact-head validation completed on `phase-197-approval-lifecycle-hardening`.

## Implemented

- When an owner-bound approval is presented for consumption after expiry, the PostgreSQL store transitions the still-approved record to `expired` inside the same transaction.
- The expiry transition writes one `expired` audit event with bounded, non-secret metadata.
- The consume attempt returns `false`; an expired approval is never consumed or authorized.
- Unit coverage verifies the expiry transition, audit event, revocation idempotency, and owner isolation.
- A disposable-PostgreSQL integration test covers concurrent single-use consumption, durable expiry/audit behavior, and the consume-versus-revoke race using independent database sessions.
- The revoke-race assertion checks that the returned consume result agrees with the committed consumption audit event, while the final grant remains revoked and cannot be consumed again.

## Validation

- Exact-head Backend Tests and PostgreSQL integration jobs passed on the prior Phase 197 head.
- The follow-up assertion hardening is committed as `092e17db70cff7d8c27609fd3c8ed53bdeeeef49`; CI must be rechecked on this exact commit before Phase 197 is considered fully closed.
- CodeQL and Dependency Review passed on the prior Phase 197 head; exact-head reruns are required for the follow-up commit.
- Integration tests use the CI disposable PostgreSQL service; no persistent database was migrated.

## Remaining review

- Review event retention and operational idempotency policy before enabling any production write path.
- Obtain independent human review before considering any merge.

## Safety boundary

- No persistent migration was applied.
- No GitHub write adapter, provider calls, paid usage, worker, or scheduler is enabled.
- No workflow permissions were broadened.
- PR #46 remains open and in Draft; PR #47 remains a Draft and is based on PR #46's exact head.
- No merge or deployment is performed by automation.
