# Phase 262: Preserve OIDC State Reader Errors

## Change
- Always attempt to clear the transient OIDC browser state cookie before continuing callback validation.
- If reading the browser-bound state cookie fails and cookie cleanup also fails, preserve the original reader failure rather than allowing the cleanup adapter error to replace it.
- If state reading succeeds but cookie cleanup fails, fail the callback closed.

## Regression coverage
- Simultaneous state-cookie reader and cleanup failures preserve the original reader error.
- The cleanup operation is still attempted.

## Verification
Run the backend test suite and repository CI checks on this draft pull request.

## Safety
Draft for review only. No merge or deployment.
