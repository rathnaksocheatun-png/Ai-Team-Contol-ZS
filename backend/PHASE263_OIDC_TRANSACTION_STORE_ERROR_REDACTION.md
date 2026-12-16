# Phase 263: Redact OIDC Transaction Storage Errors

## Change
- Treat failures from the durable, atomic OIDC login transaction consume adapter as an availability failure.
- Return a stable generic error (`code: unavailable`) instead of exposing database, connection, or adapter diagnostics to callback callers.
- Stop callback processing immediately: no authorization-code exchange or session issuance occurs when transaction consumption fails.

## Regression coverage
- Simulate a transaction-store failure containing private infrastructure diagnostics.
- Assert the caller receives only the generic availability error.
- Assert the transient state cookie is cleared and neither token exchange nor session issuance is attempted.

## Verification
Run the backend test suite and repository CI checks on this draft pull request.

## Safety
Draft for review only. No merge or deployment.
