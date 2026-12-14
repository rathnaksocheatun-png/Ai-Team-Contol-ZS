# Phase 60 — Railway staging readiness assessment

## Current verified application behavior

- The backend starts with Node.js and listens on `0.0.0.0` using Railway's `PORT` (default 3000).
- `backend/railway.toml` starts `npm start` and probes `GET /health`.
- The default `npm start` path calls `startBackend()`, which creates the HTTP server without injecting production dependencies. Login, provider, GitHub, task, and execution routes therefore remain disabled/unavailable in this default mode.
- `GET /health` reports process-level liveness only. HTTP 200 does not mean authentication, database, AI providers, or application workflows are ready.
- `GET /readyz` deliberately returns 503 unless an explicit readiness function is injected and its required dependency checks pass. Do not use `/readyz` as the Railway healthcheck for the current minimal process.
- The production runtime requires a connected PostgreSQL pool, maintained OIDC code-exchange and ID-token verification adapters, trusted TLS verification, shared authentication rate limiting, and the exact production environment contract. These are not configured in this repository deployment.
- The execution worker is created disabled and must remain disabled until separately reviewed and explicitly enabled.

## Safe staging deployment scope

A minimal Railway staging deployment can be used only as an infrastructure smoke test of the default backend process and `/health`. It is not a usable authenticated application preview and must not receive real user data, API credentials, or production traffic.

Before describing staging as application-ready, all of the following must be completed and reviewed:
1. Implement and independently review maintained OIDC adapters and trusted TLS/rate-limit integration.
2. Provision a dedicated staging PostgreSQL database and verify backup/restore and network access.
3. Rehearse migrations 001–015 on disposable staging data. Review destructive/preflight behavior and schema compatibility before applying anything. Never run migrations automatically during deployment.
4. Fix the migration manager's current `status()` behavior: it creates `schema_migrations` if absent, so it is not a strictly read-only status operation on a fresh database.
5. Configure the exact private three-identity allowlist and one Admin subject only after identities are verified through the identity provider. Never commit identity subjects or secrets.
6. Verify cookie security, CSRF, HTTPS origin, session revocation, database isolation, and the single-admin boundary using staging tests.
7. Confirm the staging deployment has no production credentials, no paid AI provider credentials, and no enabled background worker.

## Railway operator configuration

- Railway service root directory: `/backend`.
- Railway config file: `railway.toml` in that root.
- Start command: `npm start`.
- Liveness path: `/health`.
- Do not set `HOST` to loopback; leave it unset or use `0.0.0.0`.
- Use Railway's injected `PORT`; do not hardcode a port.
- Keep staging database and environment separate from production.
- Do not configure `DATABASE_URL`, OIDC secrets, vault keys, GitHub App private keys, or AI API keys until the secure production runtime and review gates are ready.
- Set resource budgets/usage alerts in Railway before creating paid resources. Railway Hobby's base charge is not a guaranteed maximum; resource overages can add cost.

## Current release status

- PR #38 is still draft and unmerged.
- The staging branch and Railway project/service have not been created by this work.
- No Railway token, database, domain, paid resource, migration, production integration, or deployment was created or activated.
- Production deployment remains out of scope for this staging-readiness phase.
