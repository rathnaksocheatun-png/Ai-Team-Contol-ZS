# Phase 254: authentication rate limiter fail-closed behavior

## Summary
- Treat authentication rate limiter exceptions as denials rather than allowing an exception to escape route dispatch.
- Add HTTP regressions for login, callback, and logout when the shared limiter throws.
- Preserve generic rate-limited responses and ensure protected OIDC flow operations do not run.

## Security behavior
A rate limiter backend failure must not bypass throttling. The shared limiter adapter now catches dependency exceptions and returns `false`, so affected authentication routes fail closed with the existing `429 rate_limited` response. Callback denial still clears the login-state cookie.

## Verification design
- Uses synthetic in-memory OIDC flow methods and a throwing limiter.
- Asserts private dependency diagnostics are not returned to clients.
- No live identity provider, database, or external account is accessed.

## Safety
Draft for review only. No merge or deployment.
