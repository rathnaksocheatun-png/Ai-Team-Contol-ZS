# Phase 199 — Approval audit idempotency and owner isolation

## Scope

This phase extends the disposable PostgreSQL integration coverage for GitHub write approvals. It does not enable the GitHub write adapter or execute provider operations.

## Assertions

- Repeating a revoke request for an already-revoked approval returns `false`.
- Repeated revocation creates exactly one `revoked` audit event.
- A user other than the approval owner cannot revoke the approval.
- A rejected foreign-owner revoke leaves the approval in `approved` state and creates no `revoked` audit event.
- Existing concurrent single-use, durable expiry, and revoke-versus-consume race assertions remain in place.

## Validation

The assertions run in the existing disposable PostgreSQL integration workflow step, using the real PostgreSQL-backed store and database sessions. CI results must be checked against this phase's exact head commit before treating the phase as verified.

## Safety boundary

- No persistent database migration is applied.
- No GitHub provider write, merge, or deployment is performed.
- No worker or scheduler is enabled.
- Pull request remains draft until reviewed and explicitly approved.
