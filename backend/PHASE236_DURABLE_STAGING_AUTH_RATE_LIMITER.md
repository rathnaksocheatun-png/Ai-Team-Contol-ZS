# Phase 236 — Durable Staging Authentication Rate Limiter

## Purpose

Provide a shared, database-backed rate limiter for the Staging authentication endpoints without introducing an in-memory-only limit that resets across process restarts or differs between replicas.

## Implementation

- `postgres-auth-rate-limiter.mjs` performs one atomic PostgreSQL upsert per request.
- Login, callback, and logout have separate default fixed-window policies. Additional action policies can be supplied by the runtime.
- The client identity resolver is injected and mandatory. It must use a platform-verified peer/proxy identity; arbitrary caller-provided forwarding headers must never be trusted.
- A dedicated HMAC key is required. Only a keyed SHA-256 digest is persisted; raw client identifiers are not written to the table.
- Database errors, invalid client identity, and invalid clock values fail closed.
- Each upsert prunes at most 100 expired rows, keeping cleanup bounded.
- Migration `036_shared_auth_rate_limit_windows.sql` defines the table and expiry index.

## Important deployment boundary

This module does not guess Railway's trusted proxy headers or the client address. A reviewed Railway transport adapter must supply `resolveClientKey` after confirming the platform's proxy trust boundary. Until then, Staging runtime composition must not claim rate limiting is production-ready.

The limiter migration is a reviewed proposal only. It has not been applied to any database. No database connection, migration, server startup, deployment, or credential access occurred in this phase.

## Verification

Unit tests use a fake PostgreSQL pool to verify atomic-upsert intent, action isolation, digest-only persistence, bounded expiry cleanup, and fail-closed behavior. They do not replace a real disposable-PostgreSQL concurrency test.
