# Phase 21 — Production readiness gate

## Readiness endpoint
- `GET /readyz` returns only `{ "status": "ready" }` with HTTP 200 when the runtime's required security dependencies are composed and a PostgreSQL `SELECT 1` succeeds.
- It returns HTTP 503 with the generic `not_ready` status when a dependency is missing or the database cannot be reached. Database errors and internal configuration details are never returned to callers.
- `/health` remains a lightweight process check; it is not a substitute for readiness.
- `/readyz` is a deployment gate, not proof that OIDC credentials, provider billing, schema migrations, or external identity-provider connectivity have been validated.

## Safe rollout checklist
1. Review and apply migrations `001`–`004` manually in a controlled database change window; this phase does not run migrations.
2. Configure an HTTPS app origin and an OIDC client with an exact registered redirect URI.
3. Supply a maintained authorization-code exchange and cryptographic ID-token/JWKS verifier implementation.
4. Supply a shared rate limiter with per-IP and per-account limits, and a trusted TLS transport verifier.
5. Configure the PostgreSQL pool, encrypted-vault master key through the hosting secret manager, backups, monitoring, and audit retention.
6. Verify `/readyz` returns 200 before routing production traffic; verify it returns 503 when PostgreSQL is unavailable.
7. Keep AI provider profiles disabled until users deliberately add and verify their own provider credentials. Provider usage may incur charges and is not guaranteed free.
8. Require a human to approve any merge and any deployment. No automatic deployment is part of this project.

## Validation boundary
Unit tests use fake pools and test doubles. They do not prove production database, identity-provider, TLS, secret-manager, or rate-limiter connectivity. No real credentials, paid APIs, migrations, merge, or deployment were used in this phase.
