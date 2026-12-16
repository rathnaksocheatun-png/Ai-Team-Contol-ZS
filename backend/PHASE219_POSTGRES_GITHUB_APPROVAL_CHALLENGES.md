# Phase 219 — PostgreSQL durable GitHub approval confirmation challenges

## Implemented

- Migration 035 adds an owner-bound challenge table linked to the selected GitHub account and the durable approval record.
- Only SHA-256 token hashes are persisted; raw confirmation tokens are never written to PostgreSQL.
- Challenges bind the selected account, repository ID, base ref and immutable SHA, plan digest, manifest digest, exact minimal write scopes, approval expiry, and a shorter challenge expiry.
- The PostgreSQL store creates challenges only while the selected account belongs to the authenticated owner and is not revoked.
- Confirmation locks the challenge row and selected account row, re-checks owner, token hash, one-time state, challenge expiry, approval expiry, and account revocation, then creates the approval, writes its audit event, and marks the challenge consumed in one transaction.
- The final challenge update re-checks expiry and unused state; any failed condition rolls back the approval and audit event.
- Migration catalog review now includes migrations 034 and 035 and validates the new owner/account and one-time constraints.
- Added a real PostgreSQL integration test for concurrent confirmation, replay, expiry, owner isolation, and account revocation.

## Validation boundary

- Unit tests and the disposable PostgreSQL workflow are intended to validate this change on the exact PR head.
- The integration script is wired into the existing disposable PostgreSQL CI job; it uses only synthetic CI fixtures.
- Migration 035 is not applied to any persistent database. The existing workflow applies migrations only to its ephemeral PostgreSQL service.
- The store is not injected into production runtime, and the confirmation service is not mounted to production HTTP routes.

## Safety boundary

- GitHub writes and provider calls remain disabled.
- No GitHub credentials, provider credentials, or production database secrets are added.
- No worker or scheduler activation, merge, or deployment.
- Human approval remains required for all merges and deployments.
