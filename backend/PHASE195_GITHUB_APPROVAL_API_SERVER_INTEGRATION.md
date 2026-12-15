# Phase 195 — GitHub Approval API Server Integration

## What changed
- Mounts the Phase 194 approval management handlers in the existing Node HTTP server.
- Routes:
  - `POST /api/github/write-approvals` — create an approval.
  - `GET /api/github/write-approvals/:approvalId` — read owner-scoped status.
  - `DELETE /api/github/write-approvals/:approvalId` — revoke an approval.
- Reuses the server's established security controls: exact browser origin, secure transport, trusted authentication, CSRF validation for mutations, bounded JSON body parsing, and a required rate limiter.
- Adds HTTP integration tests for lifecycle routes and fail-closed security behavior.

## Required application wiring
The host must construct the Phase 194 API with the durable Phase 193 store and an authenticator that reads only the server-populated identity:
```js
const githubApprovalManagementApi = createGithubApprovalManagementApi({
  store: postgresApprovalStore,
  authenticate: async request => request.auth,
});
const server = createBackendServer({
  githubApprovalManagementApi,
  authenticate: existingSessionAuthenticator,
  allowedOrigin: configuredOrigin,
  isSecureRequest: secureTransportCheck,
  verifyCsrfToken: existingCsrfVerifier,
  authRateLimiter: existingRateLimiter,
});
```
The `request.auth` object must be populated by the trusted session middleware. Never accept owner identity from a body, query string, or caller-supplied header. The rate limiter is intentionally mandatory for this route family; if absent the server returns 503.

## Concurrency and lifecycle
- HTTP handlers delegate all state transitions to the Phase 193 transactional store.
- Consumption remains a single atomic database operation under a row lock; concurrent consumers cannot both consume the same approval.
- Revocation is owner-scoped and serialized by the store's row lock. The eventual write adapter must still re-check approval state immediately before every GitHub write.
- This integration does not itself execute the consume gate or authorize any repository write.

## Not activated
- No persistent database migration is applied.
- No production session middleware, CSRF implementation, rate limiter, database pool, or API instance is configured by this change.
- No GitHub write adapter, provider call, paid usage, worker/scheduler, workflow permission expansion, merge, or deployment is enabled.
- Production wiring requires a separately reviewed configuration and owner-side security verification.

## Validation
HTTP integration tests are included. GitHub Actions must be checked on the exact PR head; absence of a workflow run is not a passing result.
