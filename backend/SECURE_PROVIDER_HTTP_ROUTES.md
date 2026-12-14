# Phase 14 — Secure provider HTTP routes

## Routes
- \`GET /api/providers\` — list safe provider metadata for the authenticated user.
- \`POST /api/providers\` — add a credential; model selection may happen afterward.
- \`PUT /api/providers/:profileId/credential\` — replace/rotate a credential.
- \`DELETE /api/providers/:profileId\` — remove a profile and its vault secret.
- \`GET /api/providers/:profileId/models\` — retrieve the provider's live model catalog.
- \`PUT /api/providers/:profileId/model\` — select only a model returned by that provider's catalog.
- \`POST /api/providers/:profileId/verify\` — verify the selected model.

## Security boundaries
The HTTP server supports dependency-injected provider route mounting. Routes remain unavailable (503) unless both provider controllers and a trusted authentication function are supplied. Mutating routes require the exact configured Origin; safe GET requests may omit Origin but any supplied Origin must match. Every provider route also requires a secure-transport predicate before authentication. The authentication function must validate a real session/token and attach only a verified \`request.auth.userId\`; body, query, and arbitrary headers are never accepted as identity.

Mutating requests require JSON and are limited to 16 KiB. Responses use no-store and security headers. Errors are normalized. Profile operations remain owner-scoped by the existing stores. A profile may be created without a model; it stays unverified until a model is selected from the authenticated provider catalog.

## Not production-enabled
The default \`startBackend()\` injects no provider dependencies, so provider routes return 503. This phase does not implement OAuth/OIDC login, session issuance/cookies, PostgreSQL provisioning or migrations, durable vault storage, KMS/master-key rotation, TLS termination, rate limiting, audit logging, or UI activation. A deployment must inject a real verified-session adapter, durable stores/vault, exact frontend Origin, and trusted secure-transport predicate. Never trust arbitrary forwarded headers to determine TLS.

No real API keys, live provider calls, billing, merge, or deployment are used in this phase.

 
## Phase 42 — CSRF and browser request validation
Cookie-authenticated state-changing browser routes (logout, provider, task, execution) require an injected `verifyCsrfToken({ request, auth })` dependency. Missing, throwing, or non-true verifier results fail closed with 403. The verifier must validate an unpredictable synchronizer token bound to the active server-side session; for logout it must validate the session represented by the request before allowing logout. Use a custom header such as `X-CSRF-Token`, compare secrets safely, rotate tokens with session lifecycle, and never log or return tokens. The default server injects no verifier.
 
Mutations also require exact Origin and reject `Sec-Fetch-Site` values other than `same-origin`. Missing Fetch Metadata is tolerated for compatible clients but never bypasses CSRF verification. Safe GET routes remain read-only. OIDC callback remains protected by OIDC state/nonce validation and is not gated by the application CSRF token.

 
The CSRF bootstrap GET permits an exact Origin or same-origin Fetch Metadata when browsers omit Origin on a safe GET. It rejects a supplied mismatched Origin and cross-site Fetch Metadata. State-changing endpoints continue to require exact Origin and the one-time session-bound CSRF verifier.
