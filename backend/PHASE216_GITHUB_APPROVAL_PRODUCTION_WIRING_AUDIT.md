# Phase 216 — GitHub write approval production wiring audit

## Finding

The repository contains the GitHub approval management API, PostgreSQL approval store, schema migration, and HTTP route dispatcher. However, the production runtime does not construct or inject these components.

Verified in `backend/production-runtime.mjs`:
- It imports and constructs the GitHub App account, installation, source browsing, task, and execution components.
- It does not import `PostgresGithubWriteApprovalStore` or `createGithubApprovalManagementApi`.
- It does not construct a durable GitHub write approval store or management API.
- Its call to `createBackendServer(...)` does not pass `githubApprovalManagementApi`.
- The server's `dispatchGithubApprovalRoute` returns HTTP 503 when the API is absent.

Therefore the approval management endpoints are deliberately unavailable in the current production runtime. This is fail-closed behavior, not a functioning production approval workflow.

## Security boundaries verified

- The route dispatcher requires secure transport, exact browser origin, trusted authenticated user, CSRF for mutations, and a configured rate limiter.
- The management API derives owner identity from the trusted authenticated context, not a caller-supplied body field.
- The PostgreSQL store verifies the selected GitHub account belongs to the owner and is not revoked before creating an approval.
- The approval is bound to selected account, repository ID, base ref, immutable base SHA, plan digest, manifest digest, exact write scopes, and expiry.
- The one-time consume operation uses a row lock and checks current account revocation state.
- The gate is preflight-only: its result explicitly keeps `githubWritesEnabled: false` and `providerCallsEnabled: false`.

## Important distinction

The existence of the approval API and migration does not mean a production approval feature is active. The current runtime does not wire it. Do not enable the route simply by adding the missing constructor: before any activation, a separately reviewed implementation must define and test the exact human approval UX, bind the authenticated user's explicit confirmation to the displayed repository/branch/commit/plan/file manifest/scopes/expiry, apply migrations through a controlled rollout, and re-check approval state immediately before each future GitHub write.

The approval-creation API currently creates a record with status `approved` when its authenticated, CSRF-protected POST is called. A future UI must ensure this POST is issued only as the result of a clear, explicit human approval action. It must not be called automatically during planning or execution preparation.

## Recommended next work (not performed here)

1. Design an explicit approval review screen showing the exact target account, repository, base ref and SHA, planned file paths, change summary/digests, exact scopes, and expiry.
2. Require a deliberate user confirmation action; do not infer approval from task creation, plan approval, or execution confirmation.
3. Add end-to-end tests proving no approval record is created before that action, and that the request cannot be replayed or altered.
4. Wire the API/store only in a separate PR after migration rollout and production configuration are independently reviewed.
5. Keep actual GitHub writes disabled until a distinct write adapter is implemented, with approval revalidation immediately before each write and explicit user approval before merge/deploy.

## Safety

- Documentation-only audit.
- No production migration, credentials, GitHub writes, provider calls, worker activation, merge, or deployment.
- This PR does not wire or enable the currently unavailable approval endpoints.
- Keep Draft pending human review.
