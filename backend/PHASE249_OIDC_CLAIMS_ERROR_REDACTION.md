# Phase 249 — OIDC claims validation and error redaction

## Changes
- Authorization-code grant adapter failures are converted to the login flow's stable unauthorized error; provider/token endpoint diagnostics are not returned to callers.
- Regression tests cover issuer, audience, authorized-party, subject, expiry, issued-at, and temporal consistency checks.
- Positive coverage confirms a multi-audience token is accepted only when its authorized party matches this client.

## Boundaries
- Tests use in-memory adapters and synthetic claims only.
- No live identity provider, real credentials, database, production server, or token exchange is used.
- No merge or deployment is performed.
