# Phase 246 — single OIDC adapter runtime bootstrap

Status: production and staging composition now consume one adapter object rather than separately supplied authorization and token-validation callbacks.

## Production

- `createProductionRuntime` accepts one `oidcAdapter` object exposing `buildAuthorizationUrl` and `completeAuthorizationCode`.
- `createProductionRuntimeWithOidc` is the asynchronous bootstrap path. It validates production configuration and verifies the required pool, trusted TLS verifier, and shared authentication rate limiter before making an OIDC discovery request.
- The bootstrap calls one injected/default `createOpenIdClientAdapter` factory with the configured issuer, client ID, client secret, and registered redirect URI.
- The same adapter instance supplies both authorization URL construction and authorization-code validation.
- Client secret remains inside the adapter closure and is not added to public runtime security metadata.

## Staging

- `createStagingRuntime` accepts one adapter object or creates it through the injected/default adapter factory.
- When it creates the adapter itself, it first verifies the actual connected database name and TLS status using PostgreSQL runtime evidence.
- Only after that check does it perform OIDC discovery.
- The same adapter instance supplies both login callbacks.
- The existing staging capability flags remain disabled.

## Tests

- Production tests cover one adapter object and asynchronous factory bootstrap from server-side config.
- Staging tests cover factory invocation only after database-name and TLS verification.
- Existing login, cookie, session, CSRF, runtime isolation, and shutdown tests remain in the suite.

## Explicit non-actions and remaining gates

- No real OIDC provider, client registration, or client secret was configured.
- No production or staging server was started.
- No persistent database, migration, Railway resource, or deployment was created.
- Phase 241 Railway ingress trust review remains a deployment gate.
- Provider execution, GitHub writes, workers, merge, and deployment remain disabled.
- PRs remain Draft until the user separately authorizes any merge.
