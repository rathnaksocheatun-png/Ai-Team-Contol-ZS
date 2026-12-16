# Backend — security and integration foundations

## Run locally
Node.js 20 or newer.
```sh
cd backend
npm test
npm start
```
Server binds to 127.0.0.1:3000. Check /health and /readyz. The default startup intentionally does not mount authenticated provider, task, or execution routes.

## Current HTTP API
- GET /health: process liveness only; it does not mean provider integrations are available.
- GET /readyz: returns ready only when an explicitly injected readiness check passes. Default startup returns 503.
- Provider, login, task, and execution routes remain disabled unless a trusted application composition injects all required dependencies.

## Phases
- Phase 5: task lifecycle domain and proposed PostgreSQL schema.
- Phase 6: provider-neutral architecture.
- Phase 7: credential lifecycle service.
- Phase 8: AES-256-GCM vault adapter and trusted-principal boundary.
- Phase 9: PostgreSQL user/profile adapters and verified-auth integration seam.
- Phase 10: fixed-endpoint adapters for OpenAI, Anthropic, Gemini, and DeepSeek plus a backend gateway.
- Phase 11: owner-scoped provider management controller boundary and normalized generation API contract.
- Phase 15: PostgreSQL encrypted-secret storage adapter and a fail-closed production composition root for the existing auth, vault, provider, and HTTP layers.

Phase 10/11 tests use mock dependencies; they do not call external AI services. New/replaced credentials remain unverified until a real provider verification workflow is implemented.

Keep credentials backend-only. Never use an in-memory test store for real credentials. Production requires a maintained identity provider, durable vault/KMS key lifecycle, database, TLS, CSRF/origin controls, request-size limits, rate limits, usage limits, audit logging, and security review. `inspectProductionRuntimeConfiguration()` checks required environment-variable presence and basic formats without returning their values. A passing report is not proof that services are reachable or secure.

## Phase 39 — production configuration gate
`production-runtime-configuration.mjs` checks the presence and basic format of APP_ORIGIN, DATABASE_URL, VAULT_MASTER_KEY, SESSION_AUDIENCE, OIDC_ISSUER, OIDC_CLIENT_ID, and OIDC_CLIENT_SECRET, and requires NODE_ENV=production. It reports only missing/invalid variable names; it never returns or logs supplied values. It is a static preflight, not a database, OIDC, TLS, or KMS connectivity test, and is not wired to activate runtime services.

## Not implemented
Production login/session issuance, OIDC signature verification library integration, GitHub App authorization, cloud database provisioning and migration execution, managed KMS/master-key lifecycle, production composition and dependency health checks, task workers, merge, or deployment. No production environment values have been configured or stored.

 
## Phase 42 — CSRF and request validation
State-changing cookie-authenticated routes fail closed unless a trusted session-bound CSRF verifier is injected. Mutations also require exact Origin and reject cross-site Fetch Metadata. The verifier must check an unpredictable session-bound token from a custom header, compare safely, and never log or expose tokens. Default startup still keeps integrations disabled; OIDC callback remains protected by its state/nonce flow.

## Phase 269 — session issuance clock boundary
Session issuance validates the injected clock before calling the trusted identity resolver or writing to PostgreSQL. An invalid clock fails closed without invoking either dependency. This is a source-level guard; default application startup and production session issuance remain disabled until separately composed and reviewed.

## Phase 270 — session expiry arithmetic boundary
Session issuance rejects an expiry timestamp that is not a safe integer or does not advance beyond the issue timestamp. This validation occurs before trusted identity lookup and database insertion, preventing unsafe arithmetic from crossing the session persistence boundary.

## Phase 271 — verified session claim boundary
Session verification validates persisted identity claims and requires issue/expiry timestamps to be safe non-negative integers, with issuance not in the future and expiry strictly after both issuance and the current clock. Malformed or inconsistent persisted rows fail closed and are not returned as verified claims.

## Phase 272 — session audience binding
Session verification requires the persisted audience to exactly match the service configured audience. A session row created for another application audience fails closed and is never returned as verified claims.

## Phase 273 — persisted issuer claim length
Session verification applies the same 512-character issuer bound used when issuing sessions. Oversized persisted issuer claims fail closed and are not returned as verified identity claims.

## Phase 274 — canonical persisted session timestamps
Session verification accepts PostgreSQL integer timestamps only as safe non-negative integers or canonical base-10 integer strings. Ambiguous coercions (including whitespace, signs, exponent, hexadecimal, decimal, booleans, and null) fail closed rather than being silently converted into claim timestamps.

## Phase 275 — session issuer URL validation
Session issuance and verification require issuer claims to be exact absolute HTTPS URLs with a hostname and without credentials, query strings, fragments, or whitespace/control characters. Invalid issuer values fail closed before trusted identity lookup or are rejected when read from persisted sessions.

## Phase 276 — canonical issuer URL regression coverage
Issuer URL regression tests cover exact canonical HTTPS origins and paths, and reject alternative spellings that the URL parser would normalize (including scheme/hostname case, explicit default ports, and dot-segment paths). Issuance rejects these values before trusted identity lookup or database writes; verification rejects matching malformed persisted claims.

## Phase 277 — OIDC subject claim validation
Session issuance and verification accept subject identifiers only as non-empty printable ASCII strings of at most 255 characters, matching the OpenID Connect subject claim boundary. Non-ASCII, control-character, blank, and oversized subjects fail closed; accepted values are preserved exactly.


## Phase 278 — OIDC audience configuration boundary
The configured session audience must be a non-empty printable ASCII identifier of at most 255 characters, with no spaces or control characters. Invalid configuration is rejected during service construction before identity-provider or database operations; accepted audience values are preserved exactly and remain matched exactly against persisted sessions.


## Phase 279 — resolved PostgreSQL user identity validation
The PostgreSQL user store accepts a resolved identity only when the returned `app_users.id` is a canonical UUID string, matching the database column type. Missing or malformed adapter results fail closed rather than being propagated as authenticated user identifiers.

## Phase 280 — session issuance user identity boundary
Before generating an opaque session token or writing an `app_sessions` row, the session service validates that the trusted user-store result is a UUID string matching the `app_users.id` PostgreSQL type. Invalid adapter results fail closed before token generation and session persistence.

 
## Phase 281 — generated session identifier boundary
Before generating the opaque bearer token or inserting a session row, the session service validates that its generated session identifier is a UUID string matching the PostgreSQL `app_sessions.id` column. Invalid identifier-generator output fails closed before token generation or database writes.
