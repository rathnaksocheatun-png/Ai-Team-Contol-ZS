# Phase 59 — Railway staging deployment safety

## Deployment flow
- The `staging` branch is the only branch allowed to trigger this workflow.
- The workflow runs the backend unit tests first.
- The Railway deployment job depends on the test job and uses the dedicated GitHub Environment `railway-staging`.
- Deployment targets only the configured Railway service and the Railway `staging` environment.
- No production deployment job, database migration, provider API call, or background worker is included.

## Required operator setup (not performed by this commit)
1. Create the Railway project and a dedicated staging backend service only after an authorized account owner reviews billing and usage.
2. Set the Railway service root directory to `/backend`, and use `backend/railway.toml` for service configuration.
3. Create a Railway staging environment and a project token scoped to that staging environment.
4. In GitHub, create the Environment named `railway-staging`.
5. Add the staging-only project token as the Environment secret `RAILWAY_TOKEN`.
6. Add the Railway backend service ID as the Environment variable `RAILWAY_SERVICE_ID`.
7. Protect the `staging` branch: require pull requests and the Backend Tests check before changes can be merged. Restrict who can push or administer branch rules.

Never put Railway tokens in source code, workflow YAML, chat, or ordinary repository variables. Do not use an account/workspace token when a project token scoped to staging is sufficient.

## Activation boundary
- This workflow is dormant until the `staging` branch exists and the GitHub Environment variables/secrets are configured.
- A manual workflow dispatch from a non-staging branch runs tests but does not deploy.
- A push to the protected `staging` branch triggers tests; deployment runs only if tests pass.
- The current PR remains draft and unmerged. This workflow does not create a staging branch, create a Railway project, add credentials, or deploy anything.
- Production remains a separate reviewed release. No automatic production deployment is defined.
- Do not enable paid resources or add billing without trusted adult/operator review.

## CLI reference
The workflow uses Railway CLI `railway up` with an explicit service, staging environment, and CI mode. The project token is provided only through the protected GitHub Environment secret.
