# Phase 258: Revoke Session When Cookie Setup Fails

## Security and reliability change
If the OIDC flow issues a server-side session but cannot write the corresponding browser cookie, it now attempts to revoke that newly issued session before returning a generic failure. Revocation errors are contained so they do not replace or expose the cookie-adapter failure.

## Regression coverage
- Simulate a cookie writer throwing a private diagnostic.
- Confirm the login does not report success.
- Confirm the newly issued session token is passed to the revocation adapter.
- Confirm private adapter diagnostics are not returned.

## Verification
Run backend tests and all repository CI checks on this draft pull request.

## Safety
Draft for review only. No merge or deployment.
