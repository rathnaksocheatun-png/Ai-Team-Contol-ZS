# Phase 61 — Railway staging setup operator checklist

This phase prepares the operator handoff. It does not create a Railway project, provision paid resources, store credentials, deploy code, or change production.

## A. Before opening Railway resources
- Confirm an authorized account owner/trusted adult has reviewed Railway Hobby billing, resource usage, and possible overages.
- Confirm the staging-only scope: backend process smoke test first; no real users, real data, AI provider keys, GitHub App private keys, or production credentials.
- Keep PR #38 draft/unmerged until code review, CI, and release documentation are reconciled.

## B. Railway dashboard actions (operator only)
1. Sign in to the intended Railway account.
2. Create a separate project named ai-team-control-center-staging.
3. Create a Railway environment named staging.
4. Create a backend service from the approved GitHub repository only after the branch/release gate is ready.
5. Set the service root directory to /backend.
6. Confirm Railway uses backend/railway.toml; start command is npm start; healthcheck is GET /health.
7. Do not provision PostgreSQL in this smoke-test-only pass. The current default backend has no connected production runtime or usable authenticated app. Database provisioning belongs to a separately reviewed phase.
8. Review the displayed resource plan and monthly/usage estimate before confirming any paid resource.

## C. GitHub staging environment
Only after the Railway staging project/service exists and the branch protection policy is reviewed:
1. Create GitHub Environment railway-staging.
2. Add RAILWAY_SERVICE_ID as an Environment variable.
3. Add a staging-scoped Railway project token as Environment secret RAILWAY_TOKEN.
4. Never paste tokens into chat, source code, workflow files, repository variables, screenshots, or logs.
5. Restrict who can deploy to the Environment and require reviewers if available.

## D. Release gate before first deployment
- PR #38 must be reviewed and merged through the repository's normal protected-branch process; do not merge merely to enable deployment.
- Create/protect the staging branch from the reviewed release commit.
- Confirm backend CI passes on the exact staging commit.
- Confirm workflow environment and service identifiers point only to staging.
- Start with a low-cost smoke test. Check /health and Railway deployment logs for startup success.
- Treat /health success as process liveness only, not application readiness.
- Do not call /readyz ready until all production-runtime dependencies are implemented and injected.

## E. Not included / explicit later approval
- No production environment or production deployment.
- No database migrations (001–015) or automatic migration job.
- No OIDC identity-provider secrets or real identity allowlist.
- No vault master key or AI API credentials.
- No GitHub App private key.
- No background worker or automatic task execution.
- No live user data.

## Expected operator completion report
Record only non-secret facts: Railway project/service names, staging environment name, selected resource sizes and displayed estimated cost, whether GitHub Environment is configured, exact deployed commit SHA, deployment status, and /health result. Never record credential values.
