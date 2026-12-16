# Phase 235 — Explicit Railway Staging Project Target

## Purpose

Make the Staging deployment target explicit so the workflow cannot silently depend on a runner-local Railway project link. This supports the approved isolation model: Staging must use its own Railway project, service, PostgreSQL database, credentials, and OIDC client, separate from Production.

## Changes

- Require `RAILWAY_PROJECT_ID` as a protected `railway-staging` environment variable.
- Continue requiring the Staging-specific `RAILWAY_SERVICE_ID` and project-scoped `RAILWAY_TOKEN`.
- Pass the explicit project ID, service ID, and Staging environment to `railway up`.
- Extend the workflow policy tests to assert all target identifiers are required and the command explicitly targets Staging.
- Keep the workflow manually dispatched, protected by the `railway-staging` GitHub Environment, and gated on reviewed runtime/database readiness.

## Why explicit project targeting matters

Railway documents `--project` as the project selector for `railway up`, and documents that it must be supplied when deploying to a specific project without relying on a linked project. The CLI also supports explicit `--service` and `--environment` selectors. See the official [Railway CLI up documentation](https://docs.railway.com/cli/up).

The Staging project ID and token must belong to the Staging project. They must not be copied from Production. This code does not create a Railway project or read any Railway secret.

## Deployment safety

- No deployment was triggered.
- No Railway project, service, database, or OIDC client was created.
- No credentials or secrets were accessed.
- The runtime entrypoint is still absent; therefore the existing deployment preflight remains closed.
- No migrations, merges, or Production actions were performed.

## Verification boundary

The policy test verifies the workflow text and safety gates. It does not prove that a future Railway project ID, service ID, token, database, or runtime is correctly configured. Those require independent verification when the owner provisions Staging resources.
