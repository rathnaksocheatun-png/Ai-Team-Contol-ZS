# Phase 18 — PostgreSQL login transactions and sessions

## Added
- Durable PostgreSQL storage for OIDC login transactions with atomic single-use consume.
- PKCE verifier encrypted at rest with AES-256-GCM and a domain-separated key derived from the configured 32-byte vault master key.
- Opaque random session bearer tokens; only SHA-256 hashes are stored in PostgreSQL.
- Session verification checks active database state and expiry; logout revokes the server-side session.
- Migration `004_oidc_login_sessions.sql` and fake-pool unit tests.

## Integration boundary
These adapters are not yet wired into the production runtime or HTTP login routes. A real deployment still needs reviewed database migrations, a real PostgreSQL pool, secure cookie adapters, configured OIDC client/authorization endpoint, code-exchange client, and maintained ID-token signature verifier. No identity provider or secrets were configured. No migrations were applied, no live sessions were issued, and no deployment was performed.

 
## Migration 012
`012_session_csrf_tokens.sql` adds a nullable hash column to the existing app session table. Existing sessions receive no CSRF token until a valid session requests one. Apply this migration only through the separately reviewed migration manager process after a database owner approves it.
