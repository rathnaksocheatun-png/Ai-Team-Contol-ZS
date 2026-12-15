# Phase 194 — GitHub Approval Management API

## Scope
Adds a framework-neutral API handler factory for creating, retrieving, and revoking durable GitHub write approvals. The host application must mount these handlers behind its existing authenticated HTTP router.

## Security contract
- The authenticated owner identity is obtained only from the injected trusted `authenticate(request)` function. Request body fields such as `userId` are ignored.
- Every operation authenticates independently.
- Create accepts only the exact minimum scopes: `contents:write` and `pull_requests:write`.
- Approval expiry is limited to 15 minutes from the injected server clock.
- Account ownership and revocation are enforced again by the Phase 193 PostgreSQL store inside its transaction.
- Retrieval and revocation are owner-scoped; foreign and unknown approval IDs return the same not-found response.
- Responses omit owner/account identifiers and never return tokens or credentials.
- Errors fail closed with bounded generic messages.

## Handler contract
`createGithubApprovalManagementApi({ store, authenticate, now })` returns `create`, `get`, and `revoke` handlers. Each handler accepts a request-like object and returns `{ status, body }`; the application router is responsible for translating this result into its framework's HTTP response.

## Not activated
This phase does not mount routes, alter existing authentication middleware, apply migration 034, enable GitHub writes, call AI providers, enable paid usage, change workflow permissions, start workers/schedulers, merge, or deploy. The handlers are preflight/API logic only. A future integration must wire the trusted authentication function from the production session layer and verify CSRF/origin protections for cookie-authenticated requests before exposing routes.

## Validation
Focused Node tests cover trusted owner binding, authentication failure, scope/expiry validation, owner-scoped status and revocation, and malformed inputs. CI status must be checked on the exact PR head; local tests are not represented as GitHub CI.
