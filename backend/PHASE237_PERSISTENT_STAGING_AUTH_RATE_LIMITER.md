# Phase 237 — Persistent Staging Authentication Rate Limiter

## Implementation

- Adds a PostgreSQL-backed atomic fixed-window limiter for OIDC login and callback attempts.
- Uses an injected trusted key resolver. The module never reads or trusts `X-Forwarded-For` or other caller-controlled forwarding headers.
- Stores only a SHA-256 digest of the action and opaque identity key; raw identity values are not persisted.
- Uses a single PostgreSQL upsert to increment/reset a fixed-window counter atomically under concurrent requests.
- Fails closed when the key resolver or database is unavailable, or when an unsupported action/key is supplied.
- Adds an additive migration and unit tests for limits, atomic SQL shape, hashing, invalid keys, and storage failure.

## Integration boundary

The staging runtime still requires a platform-reviewed key resolver that extracts a trustworthy client identity from the hosting platform's documented proxy boundary. Do not use arbitrary request forwarding headers. The new limiter is not wired into the staging server until that trusted adapter is reviewed and tested.

## Safety

No migration was executed. No database, cloud resource, server, or external provider was contacted. No production runtime behavior was changed. Deployment remains manual and blocked until the staging server entrypoint and remaining maintained adapters exist.
