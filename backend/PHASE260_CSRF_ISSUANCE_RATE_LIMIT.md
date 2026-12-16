# Phase 260: CSRF Token Issuance Rate Limit

## Change
- Require the shared authentication rate limiter for GET /auth/csrf.
- Apply the dedicated `csrf` action before invoking the CSRF token issuer.
- Fail closed with a generic unavailable response when no limiter is configured.
- Return the generic rate-limited response when the limiter denies or throws.

## Regression coverage
- Missing shared limiter returns 503 without invoking the issuer.
- A denied limiter returns 429 before token issuance.
- A throwing limiter fails closed and does not invoke the issuer.

## Verification
Run backend tests and repository CI checks on this draft pull request.

## Safety
Draft for review only. No merge or deployment.
