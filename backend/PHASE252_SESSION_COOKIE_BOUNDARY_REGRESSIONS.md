# Phase 252 — Session cookie boundary regressions

## Scope
- Cover oversized cookie headers and cookie-name prefix lookalikes.
- Ensure duplicate session and login-state cookies are rejected even when values match.
- Ensure appending a session cookie preserves an existing scalar Set-Cookie header.

## Verification
- Uses synthetic request and response objects and test tokens only.
- No production cookies, credentials, or external services.

## Safety boundary
- Draft pull request only. No merge or deployment.
