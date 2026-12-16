# Phase 266: Verify OIDC Transaction Expiry on Actual PostgreSQL

## Change
- Add an actual PostgreSQL integration test for the OIDC login transaction store.
- Verify non-expired consumption returns the decrypted PKCE verifier and deletes the row.
- Verify the exact expiry boundary returns no transaction data while still deleting the row.
- Race two consumers and verify transaction data is returned exactly once.
- Verify an invalid store clock fails closed without deleting the pending transaction.
- Add the integration test to the disposable PostgreSQL CI job.

## Safety
- Uses only ephemeral CI PostgreSQL and synthetic test data.
- No real identity provider, credentials, production database, merge, or deployment.
- Draft for review only.
