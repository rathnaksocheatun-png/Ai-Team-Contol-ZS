# Phase 251 — CSRF endpoint failure regressions

## Scope
- Verify that CSRF token issuance exceptions map to a stable unauthorized response.
- Verify malformed issuer output is rejected without leaking token material or internal diagnostics.
- Confirm security response headers remain present on failure.

## Verification
- Uses synthetic responses and in-memory issuer functions only.
- No live identity provider, production credentials, or production services.

## Safety boundary
- Draft pull request only. No merge or deployment.
