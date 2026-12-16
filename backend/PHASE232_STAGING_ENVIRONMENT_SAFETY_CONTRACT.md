# Phase 232 — Staging Environment Safety Contract

## Purpose

Prepare a safe, separate staging environment before asking the repository owner to create hosting or database resources. This phase adds a pure configuration validator and tests only. It does not provision infrastructure or connect to any external service.

## Required staging separation

- Use a dedicated staging application origin with HTTPS.
- Use a separate PostgreSQL database whose database name contains a clear `staging` marker.
- Use a database-specific staging credential, not a production credential.
- Require PostgreSQL TLS with certificate-chain and hostname verification through exactly one `sslmode=verify-full` parameter.
- Use staging-only OIDC client configuration and callback URL.
- If a GitHub App is later connected, use a dedicated staging installation and the minimum required repository permissions.
- Store all credentials only in the hosting provider's secret manager. Never commit them or send them in chat.

## Hard-disabled capabilities

The validator rejects attempts to enable any of these flags:

- `GITHUB_WRITES_ENABLED`
- `GITHUB_WRITE_APPROVAL_API_ENABLED`
- `EXECUTION_WORKER_ENABLED`
- `PROVIDER_EXECUTION_ENABLED`
- `MERGE_ENABLED`
- `DEPLOYMENT_ENABLED`

The returned policy object does not include the database URL. This reduces accidental disclosure if the result is logged.

## Configuration contract

Required variables:

- `NODE_ENV=staging`
- `STAGING_ENVIRONMENT_ID` — lowercase URL-safe identifier
- `APP_ORIGIN` — public HTTPS origin only
- `DATABASE_URL` — PostgreSQL URL with TLS and a database name containing a separate staging marker

The validator is intentionally not wired into the production runtime. It does not run migrations, start a server, activate workers, or authorize GitHub writes.

## Owner setup checklist — not yet requested

When the code and review are ready, the owner will be asked to:
1. Choose a hosting platform and create a staging-only web service.
2. Create a separate PostgreSQL staging database.
3. Configure a staging-only OIDC client and HTTPS callback.
4. Add the required values using the platform's secret manager.
5. Run only the reviewed staging migration procedure after backup/restore and rollback checks.
6. Verify health/readiness, login, session/CSRF, and database integration.
7. Keep GitHub writes, provider execution, workers, merge, and deployment actions disabled during the first staging validation.

No paid plan or billing setup is required by this code phase. If a platform later requires payment or billing details, the owner should review that separately before proceeding.

## Validation

Run:

```sh
cd backend
node --test staging-environment-policy.test.mjs
```

The tests use synthetic configuration values only. They do not contact a database or network.

## Explicit non-actions

- No hosting service was created.
- No database was provisioned or migrated.
- No production configuration was read or changed.
- No secret was requested or stored.
- No GitHub write capability, worker, provider execution, merge, or deployment was enabled.
- This phase does not claim that the application is ready for staging deployment.
