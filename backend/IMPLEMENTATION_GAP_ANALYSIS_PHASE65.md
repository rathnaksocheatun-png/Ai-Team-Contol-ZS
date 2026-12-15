# Phase 65 — Implementation gap analysis

Audit target commit: `11029d7539d43ba274080ad59b3fcd083c78c4c9`.

This phase is a source-backed gap analysis only. It does not activate production runtime, call provider APIs, create GitHub branches/PRs, start a worker, run migrations, provision Railway resources, or change billing.

## Confirmed implementation already present
- Frontend JavaScript has API clients for GitHub selection, tasks, providers, execution review, admin cleanup, and admin member listing.
- Provider UI handlers support adding/replacing credentials, choosing billing mode, loading model catalogs, verifying profiles, removing profiles, generating a test response, and manually selecting an alternative after a rate-limit response.
- Backend task planning validates the selected authenticated user, GitHub account/repository ownership, and a ready provider profile before asking the provider gateway for a plan.
- Task API supports list/get/plan/approve; approval binds the approved plan digest and selected GitHub target.
- Execution preflight/confirmation modules and database stores exist. The execution plan module currently returns `mode: plan_only`, `providerCallsEnabled: false`, and `githubWritesEnabled: false`.
- The production runtime creates an execution worker with `enabled: false` and a handler that throws `execution_handler_not_configured`.
- Default `npm start` starts `createBackendServer()` with no injected production dependencies; login/provider/task/GitHub integrations are therefore unavailable in that default mode.

## Gaps and blockers, ordered by dependency

### G0 — Release hygiene and CI
1. Reconcile PR base/head metadata and confirm the intended base branch; PR #38 currently targets `phase-35-worker-runtime-integration`, not `main`.
2. Re-run CI on the exact final candidate commit; a previous green run does not validate later changes.
3. Review all changed files, branch protection, dependency lockfile, and workflow permissions before merge.

### G1 — Frontend and runtime integration
1. Serve the web assets from the backend or a separately configured trusted frontend origin; current `server.mjs` has API routes and no static asset handler.
2. Define and test the production entrypoint that validates environment, creates PostgreSQL pool and OIDC/TLS adapters, composes `createProductionRuntime`, and closes resources safely. The current default `npm start` does not do this.
3. Confirm browser origin, HTTPS proxy trust, secure cookies, CSP/static asset policy, and CORS policy for the actual deployment topology.
4. Exercise complete user journeys in browser tests: sign-in/out, account/repository selection, provider setup and verification, task planning, approval, execution review, Admin-only screens, and Member restrictions.

### G2 — Provider readiness and safe usage
1. Complete provider contract tests against mock servers for all five providers, including malformed responses, timeout, cancellation, 401/403, 429, 5xx, and model catalog failures.
2. Confirm rate limiting, per-user quotas/cost controls, output limits, request logging redaction, and explicit user confirmation for every paid request.
3. Preserve manual provider switching only; never add silent automatic fallback. A user-declared Free mode is not proof of zero cost.

### G3 — GitHub and task execution
1. Complete GitHub App setup and validate installation ownership and repository permission boundaries.
2. Implement a bounded, isolated execution handler. It must use the approved plan digest, exact account/repository selection, branch allowlist, file/path restrictions, command allowlist, resource/time/network limits, cancellation, and complete audit events.
3. Make the four AI roles (planner/developer/reviewer/coordinator) produce structured artifacts with explicit handoffs; validate untrusted model output before any file or command operation.
4. Ensure AI can only create a branch, make scoped changes, run approved tests, and open a PR. Merge and production deployment remain human-controlled.
5. Add adversarial tests for prompt injection in repository files, malicious task descriptions, path traversal, secret exfiltration, unsafe commands, race conditions, duplicate queue delivery, and cancellation.
6. Keep the worker disabled until all above gates pass and an explicit authorized activation decision is made.

### G4 — Database and identity
1. Review migrations 001–015 and apply only to disposable staging database after backup/restore rehearsal and independent schema review.
2. Validate ownership constraints, foreign keys, migration checksum behavior, cleanup queues, session expiry/revocation, and recovery after partial failure.
3. Configure the exact three-member OIDC allowlist and one Admin identity only in protected server environment after identity verification. Never place identifiers or secrets in chat or source control.
4. Verify PostgreSQL TLS, least-privilege role, connection pooling, backups, restore drills, and retention policy.

### G5 — Staging and production release
1. Account owner/trusted adult reviews Railway billing and resource estimates before creating paid services.
2. Configure Railway Staging and GitHub Environment secrets outside chat; use a staging-scoped token.
3. Deploy only from the protected staging branch after CI; verify logs, `/health`, and end-to-end flows. `/health` is liveness only; `/readyz` needs real readiness dependencies.
4. Production requires a separate risk review, backup/restore validation, explicit release approval, and an independently configured production deployment process. No automatic production deploy.

## Recommended implementation sequence
A. Correct PR base/branch/release hygiene and CI evidence.
B. Build a secure production bootstrap and static frontend serving strategy.
C. Complete browser-to-backend end-to-end tests for sign-in, providers, GitHub selection, planning, and approval (without execution).
D. Rehearse database migrations and verify identity/access controls.
E. Implement and security-test the isolated execution handler while worker remains disabled.
F. Conduct authorized Railway Staging deployment and smoke tests.
G. Only after a separate review, decide whether to enable controlled execution; production remains separately gated.

## Release assessment
**Not ready for merge as a release, live user onboarding, execution-worker activation, or production deployment.** The project has meaningful backend modules and UI API clients, but the default runtime is not a complete deployed application and execution is intentionally plan-only/disabled. Treat each gap above as a required gate, not as a completed feature.
