# AI Team Control Center

A private, approval-gated web application project for coordinating AI providers and GitHub work across a small, explicitly allowlisted group.

## Intended capabilities
- Coordinate ChatGPT/OpenAI, Claude/Anthropic, Gemini/Google, DeepSeek, and Grok/xAI.
- Let each member choose Free-tier or Paid API mode and manually select or replace their own provider profile.
- Require explicit provider selection for each request. No silent provider fallback or automatic paid-provider switching.
- Select the GitHub account and repository manually for each task.
- Review and approve a task plan before any future execution.
- Keep one configured Admin and two ordinary Members.
- Permit automatic **Staging-only** deployment after CI passes on the protected staging branch, once the staging environment is configured and the release has been reviewed.
- Keep Production deployment and PR merge under separate human approval.

## Repository structure
- `web/` — dashboard preview; currently not a fully operational connected application.
- `backend/` — Node.js backend modules, API contracts, security foundations, provider adapters, task lifecycle, PostgreSQL adapters, and migration files.
- `.github/workflows/` — CI and guarded Railway Staging workflow.
- `backend/migrations/` — proposed PostgreSQL migrations; not applied to a live database.

## Current verified status (Phase 63 audit)
- Backend tests passed on the previously checked CI run; rerun CI on the exact final release commit before merging.
- Default `npm start` launches a basic server and `/health` is process liveness only. It does not activate production authentication or provider integrations.
- Production runtime composition exists but requires trusted OIDC, PostgreSQL, vault, TLS, rate-limiter, and other injected dependencies.
- The web dashboard is still a safe preview; important controls are disabled until the secure backend is configured.
- Task plan approval currently saves an approval record; it does not start a working AI coding execution pipeline.
- The execution worker remains disabled and its handler is not configured.
- Migrations 001–015 are not applied and need disposable-database rehearsal and review.
- No Railway project/service, staging database, GitHub Environment secrets, live provider credentials, or deployment has been configured.
- PR #38 remains Draft and unmerged.

## Deployment policy
- CI must pass before any Staging deployment.
- Automatic deployment is limited to the protected `staging` branch and the `railway-staging` GitHub Environment.
- Staging deployment requires a staging-scoped Railway token and service ID stored as GitHub Environment secrets/variables. Never commit secrets or paste them into chat.
- Production deployment is not configured in the current workflow. Production release requires separate explicit human approval and trusted account-owner review.
- PR merges are never performed by the AI.
- Paid hosting/API billing requires the account owner and appropriate trusted-adult review. Free-tier labels do not guarantee zero cost or unlimited usage.

## Local checks
Node.js 20 or newer:
```sh
cd backend
npm test
npm start
```
Then open `http://127.0.0.1:3000/health`. A successful response confirms process liveness only, not end-to-end readiness.

## Before first real staging deployment
1. Complete PR review and reconcile all code/security findings.
2. Merge only through the repository's approved protected-branch process.
3. Create/protect the staging branch from the reviewed commit.
4. Have the account owner/trusted adult review Railway resource pricing before provisioning.
5. Configure the Railway Staging project/service and GitHub `railway-staging` Environment.
6. Run CI on the exact staging commit, deploy, and verify process logs and `/health`.
7. Do not add production secrets, real user data, AI provider keys, or apply migrations during the basic smoke test.

This project is not yet ready for live users or Production deployment.