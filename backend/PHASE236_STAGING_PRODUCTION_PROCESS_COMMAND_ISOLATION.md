# Phase 236 — Staging and Production Process Command Isolation

## Change

The backend package keeps its existing production/default process command:

- `npm start` → `node server.mjs`

A separate staging command is declared:

- `npm run start:staging` → `node staging-server.mjs`

This prevents a staging bootstrap from silently replacing the default production process entrypoint.

## Deployment preflight

The Railway staging workflow verifies both commands explicitly and requires the staging entrypoint and its tests to exist before it can reach the deployment step. The staging deployment remains manual-only and still requires:

- an explicit `confirm_staging_deploy=true` workflow input;
- the exact `staging` branch;
- protected `railway-staging` GitHub Environment approval;
- explicit staging project and service identifiers;
- `STAGING_RUNTIME_READY=true`;
- `STAGING_DATABASE_ISOLATED=true`;
- a passing backend test job.

## Current blocker

`backend/staging-server.mjs` is intentionally not created by this phase. A real bootstrap still needs reviewed, maintained PostgreSQL and OIDC dependencies, a verified OIDC discovery/JWKS and authorization-code adapter, a trusted platform TLS boundary, and a shared durable authentication rate limiter. The current repository package has no declared runtime dependencies, and the existing staging runtime requires these adapters to be injected.

Do not add placeholder adapters, trust arbitrary forwarded headers, or enable deployment by setting readiness variables before those dependencies and tests exist.

## Safety boundary

This phase does not create cloud resources, connect to a database, run migrations, deploy, merge, or enable provider execution, GitHub writes, workers, merge, or deployment capabilities. Production remains on its existing process command.
