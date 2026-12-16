# Phase 259: Login State Cookie Cleanup

## Change
- Read the browser-bound OIDC login-state cookie inside a try/finally block.
- Always clear the transient login-state cookie, including when the cookie reader throws.
- Preserve fail-closed behavior: a reader failure prevents transaction consumption and authorization-code exchange.

## Regression coverage
- Simulates a login-state cookie reader throwing a private diagnostic.
- Confirms the clear-cookie adapter runs exactly once.
- Confirms authorization-code exchange is not called and the pending transaction is not consumed.

## Verification
Run the backend test suite and repository CI checks on this draft pull request.

## Safety
Draft for review only. No merge or deployment.
