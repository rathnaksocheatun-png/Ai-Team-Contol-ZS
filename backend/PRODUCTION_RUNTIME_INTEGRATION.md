# Phase 19 — production OIDC runtime and secure session cookies

## Runtime integration
- PostgreSQL OIDC transaction store with encrypted PKCE verifier and atomic single-use consume.
- PostgreSQL opaque sessions; only SHA-256 token hashes are stored and active sessions are checked in PostgreSQL.
- Authorization Code + PKCE login flow backed by one discovered `openid-client@6.9.1` adapter; authorization URL construction, code exchange, and ID-token validation remain one trusted boundary.
- `__Host-ai-team-session` cookie: Secure, HttpOnly, SameSite=Lax, Path=/, no Domain, bounded lifetime.
- Login, callback, and logout routes are now injected into the backend server. Logout revokes the server session and clears the cookie.

## Server-side configuration
- `APP_ORIGIN`: exact HTTPS frontend origin.
- `OIDC_ISSUER`: HTTPS issuer.
- `OIDC_REDIRECT_URI`: exact HTTPS callback registered with the identity provider.
- `OIDC_CLIENT_ID`, `OIDC_AUDIENCE`, `DATABASE_URL`, `VAULT_MASTER_KEY`.
- Optional `SESSION_LIFETIME_SECONDS` (300–86400), `PORT`, `HOST`. Store all secrets in hosting secret management only.

## Required adapters
The host bootstrap must call `createOpenIdClientAdapter` with the trusted HTTPS issuer, client ID, client secret, and registered redirect URI, then inject its `buildAuthorizationUrl` and `completeAuthorizationCode` callbacks into the runtime. Discovery metadata is the source of the authorization, token, and JWKS endpoints; there is no independently configured authorization endpoint. The adapter uses `ClientSecretBasic`, bounded outbound requests, PKCE, expected state, expected nonce, and `authorizationCodeGrant`, returning only `tokens.claims()` after library validation. The login flow additionally enforces issuer, audience/authorized-party, subject, issued-at, expiry, and token-age rules. Never accept token endpoints or issuers from callback input. Never log authorization codes, state, nonce, verifiers, ID tokens, session tokens, cookies, or credentials.

## Security and deployment notes
The session cookie is host-only (`__Host-`), Secure, HttpOnly, SameSite=Lax, Path=/. Callback must use HTTPS. State and nonce are single-use; PKCE uses S256. Logout and provider state-changing routes require exact Origin checks. Review CSRF and cookie behavior for the actual frontend/API hosting topology before launch.

## Database migrations
Apply migrations in order under controlled review: 001 initial schema, 002 provider profiles, 003 encrypted provider secrets, 004 OIDC login transactions and app sessions. No automatic migration is run by the app.

## Not production-ready yet
No identity provider is selected or configured; no real OIDC discovery, token exchange, or signature/JWKS verification has occurred. The `openid-client` adapter is implemented and tested with controlled fixtures, but no live provider is configured; runtime bootstrap must create and inject the adapter before login routes can work. No database migration was applied or database provisioned. Hosting, TLS, trusted proxy configuration, KMS/master-key management, rate limiting, audit logging, CSRF review, monitoring, and independent security review remain. Tests use fake adapters. No real credentials, AI provider calls, paid services, merge, or deployment were used.

## Phase 44 — session-bound CSRF runtime wiring
- Production runtime constructs one session-bound CSRF adapter from the same host-only session-cookie reader and PostgreSQL session service used by verified authentication.
- The adapter is injected into the backend server for CSRF bootstrap, logout, Provider, Task, and Execution mutation boundaries.
- The same verifier is injected into the GitHub App HTTP API so account disconnect is protected by the same active-session token lifecycle.
- Provider mutation routes reject missing, invalid, throwing, or unavailable CSRF verification before reading mutation bodies or invoking provider controllers.
- Each request is checked at one outer HTTP boundary; controller APIs do not consume the one-time token again.
- OIDC authorization callback remains on its state, nonce, and PKCE flow and is not subjected to application CSRF token validation.
- No production environment was configured and no database migration was applied. Runtime composition is code-only until an independently reviewed deployment is approved.