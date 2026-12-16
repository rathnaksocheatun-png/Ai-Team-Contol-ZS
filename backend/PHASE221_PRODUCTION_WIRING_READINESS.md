# Phase 221 — Production wiring readiness and security verification

## Decision: production approval routes remain disabled

The Phase 220 confirmation API is not connected to `createProductionRuntime`. This is intentional. Phase 221 adds explicit runtime status flags and a regression test proving both confirmation endpoints continue to return HTTP 503 in the production composition until a separate activation review is approved.

## Verified production composition

- Production runtime constructs verified OIDC session authentication and session-bound CSRF adapters.
- The HTTP server receives the trusted `authenticate`, exact `APP_ORIGIN`, TLS verifier, shared rate limiter, and CSRF verifier.
- Production runtime currently does not construct `PostgresGithubApprovalConfirmationStore` or `createGithubApprovalConfirmationApi`.
- Production runtime does not pass `githubApprovalConfirmationApi` to the HTTP server.
- The server therefore returns `github_approval_confirmation_unavailable` for both Phase 220 endpoints.
- Runtime security metadata now explicitly reports `githubWriteApprovalApiEnabled: false` and `githubWritesEnabled: false`.

## Migration status

Migrations 034 and 035 are included in the repository and have been applied by CI to disposable PostgreSQL for integration tests. This is not a production migration rollout. No production database was modified by this phase.

Before any activation, an independently reviewed rollout must:
1. Confirm the production migration runner, backup, rollback, and migration ownership procedures.
2. Apply migrations 034 and 035 through the authorized production database process.
3. Confirm the actual production schema and constraints before enabling routes.
4. Validate session-to-user mapping and CSRF issuance/verification against the deployed OIDC cookie configuration.
5. Replace the current opt-in review module's caller-supplied review data with a server-issued, immutable review payload that includes the complete path/operation manifest and change summary.
6. Integrate the review module into the actual authenticated application route and verify keyboard/mobile interaction, cancellation, challenge expiry, and re-authentication behavior.
7. Add an independent approval-state check immediately before each future GitHub write. A valid approval record alone must never be treated as permission to merge or deploy.
8. Conduct a dedicated security review and receive explicit human authorization to enable the production approval endpoints.

## Security regression test

The new production-runtime test starts the composed HTTP server and verifies:
- The runtime flags report approval API and GitHub writes disabled.
- Both POST endpoints return HTTP 503 with the stable unavailable response.
- No approval confirmation API/store is created or exposed by the runtime.

## Safety boundary

- No production approval API wiring.
- No production migrations or database changes.
- No GitHub write adapter or write operation.
- No provider execution, worker activation, merge, or deployment.
- Draft PR only; human review and approval remain required.
