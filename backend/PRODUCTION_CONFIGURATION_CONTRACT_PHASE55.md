# Phase 55 — Production Configuration Contract Alignment

- Aligns the static production preflight with the exact environment-variable names consumed by `validateProductionConfig`.
- Requires `NODE_ENV=production`, HTTPS `APP_ORIGIN`, `OIDC_ISSUER`, `OIDC_AUTHORIZATION_ENDPOINT`, and `OIDC_REDIRECT_URI`, PostgreSQL `DATABASE_URL`, canonical 32-byte base64 `VAULT_MASTER_KEY`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_AUDIENCE`, and the exact three-subject private allowlist plus its single admin subject.
- Removes the obsolete `SESSION_AUDIENCE` name from the preflight contract; runtime uses `OIDC_AUDIENCE`.
- Runtime validation now also requires production mode and validates the OIDC client-secret length. The secret is not included in returned runtime metadata or diagnostics.
- Preflight reports only missing/invalid variable names. It never returns configured values, identity subjects, or credentials.
- The injected OIDC code-exchange adapter remains responsible for using the trusted server-side client secret; no browser-provided secret is accepted.
- Tests cover runtime/preflight naming parity, missing endpoints/audience, malformed HTTPS endpoints, invalid client-secret length, and value redaction.
- This is static validation and local unit testing only. No live OIDC, database, provider API, credential, billing, worker, merge, or deployment is activated.
