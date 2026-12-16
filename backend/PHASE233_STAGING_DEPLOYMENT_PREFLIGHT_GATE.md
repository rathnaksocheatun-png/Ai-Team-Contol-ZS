# Phase 233 — Staging Deployment Preflight Gate

## Why this phase exists

The repository has a manually dispatched Railway staging workflow, but the backend currently exposes a production-only runtime constructor and the default server entry point does not compose the authenticated production services. A staging deployment at this point could publish an incomplete application. A staging URL or database alone would not make it ready.

## New fail-closed deployment requirements

The Railway staging deployment job now requires all of the following:

1. The workflow is manually dispatched with `confirm_staging_deploy=true`.
2. The selected ref is exactly `refs/heads/staging`.
3. The protected GitHub Environment `railway-staging` permits the job.
4. Repository variable `STAGING_RUNTIME_READY=true` is set only after a separately reviewed staging runtime exists.
5. Repository variable `STAGING_DATABASE_ISOLATED=true` is set only after a separate staging PostgreSQL database is verified.
6. `backend/staging-runtime.mjs` exists and passes Node syntax checking.
7. `backend/staging-runtime.test.mjs` exists and passes before the Railway CLI can run.
8. The protected environment supplies the Railway service token and service ID.

If the new readiness variables are absent, the deploy job is skipped. If the runtime module or tests are missing, the job fails before installing/running Railway deployment commands.

## Current verified state

- Phase 232 adds a pure staging configuration validator and its unit tests.
- No staging runtime module exists yet.
- No staging runtime test suite exists yet.
- No staging server, database, OIDC client, Railway project, or Railway service has been provisioned or verified.
- Therefore the new deployment gate is intentionally closed.
- The Railway workflow has not been run and no deployment has occurred.

## Next engineering work

1. Implement a separate `createStagingRuntime` without weakening `createProductionRuntime` validation.
2. Reuse the existing secure OIDC/session/CSRF and PostgreSQL store composition only after reviewing staging-specific configuration and isolation.
3. Keep GitHub writes, approval activation, provider execution, background workers, merge, and deployment execution disabled inside the staging runtime.
4. Add runtime composition tests proving production mode is rejected and staging cannot connect to production database names.
5. Add a staging health/readiness smoke test that reveals no secrets or internal configuration.
6. Only after these checks pass should the owner be asked to create the staging resources and set protected environment variables.

## Safety

This phase changes only repository workflow configuration and documentation. It does not create resources, access secrets, run migrations, trigger the workflow, merge PRs, or deploy.
