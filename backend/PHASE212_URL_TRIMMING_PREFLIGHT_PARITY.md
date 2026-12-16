# Phase 212: URL trimming preflight parity

## Finding

The production runtime trims required environment values before parsing URLs. Static preflight previously passed raw APP_ORIGIN, DATABASE_URL, OIDC_ISSUER, OIDC_AUTHORIZATION_ENDPOINT, and OIDC_REDIRECT_URI values to URL parsing. A value with harmless surrounding whitespace could therefore pass runtime validation but be reported invalid by preflight.

## Changes

- Trim URL and PostgreSQL connection-string values before parsing in preflight.
- Add a regression test covering all five URL environment values with surrounding whitespace.

## Safety

Static validation and tests only. No production credentials, database writes, provider calls, worker activation, merge, or deployment.
