# Phase 261: OIDC Login Startup Cleanup

## Change
- Treat OIDC login startup as one setup operation after its durable one-time transaction is stored.
- If writing the browser state cookie or building/validating the authorization URL fails, best-effort consume the just-created transaction and clear the transient browser state cookie.
- Preserve the original failure for the route's existing generic error handling; cleanup failures do not mask it.

## Regression coverage
- Invalid authorization URL state rolls back the transaction and clears the browser cookie.
- A state-cookie writer failure rolls back the transaction and clears the browser cookie.

## Verification
Run backend tests and repository CI checks on this draft pull request.

## Safety
Draft for review only. No merge or deployment.
