# Phase 255: require authentication rate limiter

## Summary
- Require the shared rate limiter for OIDC login, callback, and logout routes in the backend HTTP server.
- Return a generic service-unavailable response when the limiter dependency is absent.
- Clear pending login state on callback requests that cannot be rate-limited.
- Add regression coverage proving protected OIDC flow operations do not run without the limiter.

## Rationale
Production runtime already requires a shared authentication rate limiter. This change makes the lower-level HTTP server boundary enforce the same invariant, preventing direct or partially configured server construction from silently allowing authentication requests without throttling.

## Verification
Tests use synthetic OIDC flow dependencies and assert generic responses without exposing internals. Draft for review only; no merge or deployment.
