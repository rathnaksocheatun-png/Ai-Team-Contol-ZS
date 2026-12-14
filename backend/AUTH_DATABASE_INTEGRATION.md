# Phase 9 — authentication and database integration boundary

## What this phase adds
- A PostgreSQL user-store adapter that maps a verified identity-provider issuer/subject pair to the existing `app_users` row.
- A PostgreSQL provider-profile store implementing the owner-scoped `get`, `list`, `save`, and `delete` contract used by the credential service.
- A small auth-context adapter that accepts identity claims only from an injected, trusted session verifier and then sets `request.auth.userId`.
- Unit tests using fake query pools; no database connection is opened.

## Deliberate security boundary
This phase does **not** implement OAuth/OIDC, password login, session cookies, token verification, refresh tokens, CSRF protection, or logout. The injected `verifySession(request)` must be supplied by a maintained identity/session provider integration and must validate signature, issuer, audience, expiry, nonce/state where applicable, and revocation before returning claims. Never pass browser-supplied `userId`, headers, or request-body identity into the user store.

The PostgreSQL adapters use parameterized queries and enforce user ownership in every provider-profile read, update, and delete. The profile table stores only the opaque `secret_ref`; encrypted credentials remain in the vault. No raw AI API key is written to PostgreSQL.

## Database requirements
- Existing migrations `001_initial_schema.sql` and `002_provider_profiles.sql` are prerequisites.
- The application database role should have only the required table permissions.
- Use TLS to the database, a managed connection pool, backups, and a secret manager for database credentials.
- Run migrations only after selecting and reviewing a database provider. No provider has been selected, no database has been provisioned, and no migration has been applied in this phase.

## Wiring contract
Construct `PostgresUserStore` and `PostgresProviderProfileStore` with a trusted PostgreSQL-compatible pool. Construct `createVerifiedAuthContext` with a production session verifier and the user store. Pass the provider-profile store to `ProviderCredentialService`. Keep all adapters on the backend.

## Not implemented
No production sign-in, database connection string, PostgreSQL driver dependency, migration runner, HTTP routes, API-key UI, provider verification, AI requests, task workers, GitHub OAuth/App installation, merge, or deployment. Tests are added but must be run in CI or a local Node.js 20+ environment before production use.
