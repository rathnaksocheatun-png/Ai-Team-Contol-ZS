# AI Team Control Center

A private, approval-gated web application project for coordinating AI providers and GitHub work across a small, explicitly allowlisted group.

## Intended capabilities
- Coordinate ChatGPT/OpenAI, Claude/Anthropic, Gemini/Google, DeepSeek, and Grok/xAI.
- Let each member choose Free-tier or Paid API mode and manage their own provider profiles.
- Keep provider selection and any paid-mode use explicit; no silent paid-provider switching.
- Select the GitHub account and repository manually for each task.
- Review and approve a task plan before any future execution.
- Keep one configured Admin and two ordinary Members.
- Permit automatic Staging-only deployment after CI passes on the protected staging branch, once the staging environment is configured and reviewed.
- Keep Production deployment and PR merge under separate human approval.

## Repository structure
- `web/` — dashboard preview; not a fully operational connected application.
- `backend/` — Node.js backend modules, API contracts, security foundations, provider adapters, task lifecycle, PostgreSQL adapters, and migration proposals.
- `.github/workflows/` — CI and guarded Railway Staging workflow.
- `backend/migrations/` — proposed PostgreSQL migrations 001–019; not applied to a live database.

## Current verified status (Phase 100 audit)
- The Phase 100 audit and its source-level corrections are documented in `backend/FINAL_SECURITY_ARCHITECTURE_AUDIT_PHASE100.md`.
- The exact audit commit must have a fresh successful CI run before it can be considered validated. Do not rely on an older CI result.
- Default `npm start` launches a basic server. `/health` confirms process liveness only; production authentication/provider dependencies are not wired into the default bootstrap.
- The web dashboard is a safe preview; backend-dependent controls are not a complete working user journey.
- Task approval does not launch a complete AI coding execution pipeline. The execution worker remains disabled.
- Office upload is a contract, not a mounted HTTP upload endpoint. No real private object storage, managed encryption keys, parser/OCR sandbox, or deletion reconciler is configured.
- Migrations 001–019 are proposals and have not been applied to a persistent database. Phase 99 tests use fake PostgreSQL pools, not real integration/concurrency tests.
- Design Slide and Trend AI are not fully operational processing features.
- No Railway project/service, staging database, GitHub Environment secrets, live provider credentials, or deployment has been configured.
- PR #38 remains Draft and unmerged.

## Deployment and approval policy
- CI must pass before any Staging deployment.
- Automatic deployment is limited to the protected `staging` branch and the `railway-staging` GitHub Environment.
- Staging deployment requires a staging-scoped Railway token and service ID stored as GitHub Environment secrets/variables. Never commit secrets or paste them into chat.
- Production deployment is not configured in the current workflow. Production release requires separate explicit human approval and trusted account-owner review.
- AI must not merge PRs.
- Paid hosting/API billing requires account-owner and appropriate trusted-adult review. Free-tier labels do not guarantee zero cost or unlimited usage.

## Local checks
Node.js 20 or newer:
```sh
cd backend
npm test
npm start
```
Then open `http://127.0.0.1:3000/health`. A successful response confirms process liveness only, not end-to-end readiness.

## Before first real staging deployment
1. Close all P0/P1 findings in the Phase 100 audit.
2. Obtain independent security/code review and fresh CI on the exact release commit.
3. Merge only through the repository's approved protected-branch process.
4. Create/protect the staging branch from the reviewed commit.
5. Have the account owner/trusted adult review Railway resource pricing before provisioning.
6. Configure staging infrastructure and run controlled smoke tests.
7. Do not add production secrets, real user data, provider keys, or apply migrations during a basic smoke test.

**This project is not ready for live users or Production deployment.**
