# Phase 265: Enforce OIDC Transaction Expiry at Atomic Consumption

## Change
- Consume a login transaction with one PostgreSQL statement.
- Return/decrypt transaction data only when its expiry is later than the store's current time.
- Expired rows are still consumed (deleted) but their nonce and encrypted PKCE verifier are never returned.
- Fail closed if the store clock does not provide a safe integer timestamp.

## Regression coverage
- Verify the atomic delete-and-filter query and its timestamp parameter.
- Verify expired transactions return null and are consumed.
- Verify an invalid clock prevents database access.

## Verification
Run backend tests and repository CI checks on this draft pull request.

## Safety
Draft for review only. No merge or deployment.
