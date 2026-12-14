# Phase 15 — production runtime composition

This phase adds a composition root; it does not provision cloud services or turn on a live deployment.

## What is wired
- PostgreSQL user and provider-profile stores.
- PostgreSQL storage for AES-256-GCM encrypted provider-secret records.
- The existing AES-GCM vault, credential lifecycle service, provider adapters/gateway, model catalog, and provider controllers.
- Verified-session context with exact configured issuer and audience checks.
- Provider HTTP routes with exact frontend Origin and an injected trusted TLS predicate.

## Required runtime configuration
Set these variables only in the hosting platform's server-side secret/configuration manager:
- `APP_ORIGIN`: exact HTTPS frontend origin, no path/query.
- `OIDC_ISSUER`: HTTPS issuer identifier.
- `OIDC_AUDIENCE`: expected audience.
- `DATABASE_URL`: PostgreSQL connection URL.
- `VAULT_MASTER_KEY`: canonical base64 encoding of exactly 32 random bytes.
- Optional `PORT` and `HOST`.

Never commit an environment file containing real values. Never put the vault key, database URL, session secrets, or provider API keys in browser code, GitHub commits, or chat messages.

## Required injected infrastructure
The application host must create a connected PostgreSQL pool and inject:
1. A maintained OIDC/session verifier that validates signature, issuer, audience, expiry, nonce/state where applicable, and revocation.
2. A trusted TLS predicate based on the hosting platform's authenticated transport context. Do not trust arbitrary `X-Forwarded-Proto` headers.
3. The connected PostgreSQL pool.
4. A fetch implementation with outbound network restrictions and sensible limits.

The runtime checks issuer/audience claims again before resolving a local user. It does not implement login, issue sessions/cookies, or validate OIDC signatures itself.

## Database setup
Review and apply migrations in order using a controlled migration process:
1. `migrations/001_initial_schema.sql`
2. `migrations/002_provider_profiles.sql`
3. `migrations/003_encrypted_provider_secrets.sql`

Migrations are not run automatically at startup. Use TLS database connections, least-privilege database credentials, backups, retention controls, and a managed secret/KMS process for master-key storage and rotation.

## Important limitations
- No database, identity provider, hosting, KMS, TLS termination, or paid service was provisioned.
- No live login, real session verification, database migration, provider API request, or billing was performed.
- The runtime factory fails closed unless all critical adapters are explicitly injected.
- This is an integration foundation, not a production security certification. Complete threat modeling, rate limiting, CSRF protections appropriate to the chosen session mechanism, audit logging without secrets, monitoring, backup/restore testing, and independent security review before real users or credentials.
- No merge or deployment is performed.

## Phase 16 — session verification
The production runtime now accepts two explicit adapters:
- `readSessionToken(request)`: read a server-issued session cookie only. Do not read tokens from query parameters, request bodies, or arbitrary identity headers.
- `verifySessionToken(token, { issuer, audience })`: use a maintained OIDC/JWT library to verify cryptographic signature, allowed algorithms, issuer, audience, expiry, key rotation/JWKS, and token profile requirements.

The new verifier boundary independently checks exact issuer/audience, subject, expiry, issued-at, optional not-before, and maximum token lifetime before the verified identity is mapped to a local user. Signature verification is not reimplemented here.

For browser sessions, the future login service must issue Secure, HttpOnly, SameSite cookies and apply CSRF protections appropriate to the chosen flow. State-changing provider routes already require the exact configured Origin. Login redirects, authorization-code exchange, nonce/state storage, cookie issuance, refresh, logout, and revocation remain unimplemented.

No live identity provider or user session was connected.
