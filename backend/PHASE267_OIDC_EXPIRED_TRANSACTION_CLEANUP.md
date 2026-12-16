# Phase 267: Bounded Concurrent Cleanup for Expired OIDC Transactions

## Change
- Add an explicit bounded cleanup operation to the PostgreSQL OIDC transaction store.
- Select expired rows in expiry order and delete them with one statement.
- Use row locks with SKIP LOCKED so concurrent cleanup workers do not contend on or double-claim the same rows.
- Keep unexpired login transactions untouched.
- Validate cleanup batch sizes and the store clock before database access.
- Return only the number of deleted rows; never return or log nonce, state, or PKCE material.

## Regression coverage
- Parameterized bounded cleanup and default batch size.
- Invalid batch size, invalid clock, and invalid database count handling.
- Actual PostgreSQL test with concurrent cleanup workers, expired rows, and a live row.

## Operations
- This adds a callable cleanup primitive only; it does not schedule a production worker.
- Any scheduler or production activation requires separate review and approval.

## Safety
Draft for review only. Synthetic test data and disposable CI PostgreSQL only. No merge or deployment.
