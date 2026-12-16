# Phase 264: Redact OIDC Transaction Creation Errors

## Change
- Treat failures from durable OIDC login transaction creation as a generic availability failure.
- Do not expose database, connection, or adapter diagnostics to login-start callers.
- Fail before writing the transient browser state cookie or constructing the authorization redirect.

## Regression coverage
- Simulate transaction-store creation failure with private infrastructure diagnostics.
- Assert only the stable generic availability error is returned.
- Assert no state cookie is written and no authorization URL is constructed.

## Verification
Run the backend test suite and repository CI checks on this draft pull request.

## Safety
Draft for review only. No merge or deployment.
