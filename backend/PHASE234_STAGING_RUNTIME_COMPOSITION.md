# Phase 234 — Staging Runtime Composition

## Scope

This phase adds a separate staging-only runtime composition. It reuses the existing authenticated OIDC, PostgreSQL session, CSRF, and user-store modules without relaxing the production runtime's `NODE_ENV=production` requirement.

## Runtime contract

- Requires `NODE_ENV=staging` and the Phase 232 staging environment policy.
- Requires HTTPS OIDC issuer, authorization endpoint, and callback, plus a dedicated staging client/audience and a canonical 32-byte vault key.
- Requires injected PostgreSQL, maintained OIDC code-exchange and ID-token verification adapters, a trusted TLS request verifier, and a shared authentication rate limiter.
- Verifies the live PostgreSQL connection reports both the exact staging database name and TLS enabled through `pg_stat_ssl` before composing routes.
- Uses the existing durable OIDC transaction store, PostgreSQL session service, secure host cookies, CSRF adapter, and verified user identity attachment.
- Exposes readiness only while the database responds to a read-only `SELECT 1`.
- Does not return database URLs, OIDC client secrets, or vault keys in its public runtime metadata.

## Explicitly not composed

This staging runtime does not instantiate provider gateways, provider credential management, GitHub App integrations, GitHub write or approval APIs, execution queues/workers, merge executors, deployment executors, or provider execution adapters. All corresponding capability flags remain false.

## Deployment status

This is a runtime composition module, not a host bootstrap. The repository still lacks a reviewed staging process entrypoint and concrete platform-specific PostgreSQL/OIDC adapter bootstrap. The Railway workflow must therefore continue to fail closed until a separate entrypoint and its tests are implemented and reviewed. No server, database, OIDC client, Railway project, or service is created by this phase.

## Verification

The dedicated tests cover production-mode rejection, missing trusted adapters, actual connected-database name mismatch, health/readiness behavior, disabled integration flags, and secret omission. These tests use an isolated fake pool; they do not claim to verify a real staging database or cloud deployment.
