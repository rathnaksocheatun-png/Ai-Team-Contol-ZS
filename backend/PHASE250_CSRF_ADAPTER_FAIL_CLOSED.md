# Phase 250 — CSRF adapter fail-closed regressions

## Scope
- Convert session-reader and CSRF service exceptions into fail-closed adapter results.
- Validate issued CSRF tokens against the adapter token format before returning them.
- Add regression tests for reader, issuer, and consumer failures and malformed issued tokens.

## Verification
- Tests use in-memory functions and synthetic tokens only.
- No real identity provider, credentials, production database, or network integration is used.

## Safety boundary
- Draft pull request only. No merge, production execution, or deployment.
