# Phase 240 — Reconcile Staging Authentication Rate Limiting

## Resolution

The repository contained two competing draft implementations for migration version 036. This phase keeps one canonical implementation and removes the duplicate schema design before any migration has been merged or applied.

The canonical implementation uses:
- A dedicated HMAC key and HMAC-SHA-256 digests; raw client identities are never persisted.
- Independent fixed-window policies for login, callback, logout, and configurable actions.
- Atomic PostgreSQL upserts with bounded expired-row cleanup.
- Mandatory injected client-identity resolution. Arbitrary forwarding headers are not trusted.
- Fail-closed behavior for identity, configuration, clock, and database errors.

Migration 036 is reconciled to `auth_rate_limit_windows`, with a composite key by digest, action, and fixed-window start. The competing `auth_rate_limit_buckets` schema is removed from this draft chain.

## Real PostgreSQL verification

A disposable-PostgreSQL integration test exercises 48 concurrent requests and verifies exact admission count, action isolation, client isolation, HMAC-only persistence, and bounded expiry cleanup. It refuses to run unless the CI host and database are the designated local disposable service.

## Safety

No Staging or Production database was contacted. No migration was executed against a persistent environment. The limiter remains unwired to the runtime until a trusted hosting ingress identity adapter is independently verified. No merge or deployment was performed.
