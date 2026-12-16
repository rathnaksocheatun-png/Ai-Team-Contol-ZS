# Phase 247 — OIDC bootstrap fail-closed regression coverage

Status: adds deterministic production-bootstrap regression tests; no live identity provider is contacted.

## Scope

- Verify the asynchronous production bootstrap rejects a missing PostgreSQL pool before invoking the OIDC adapter factory.
- Verify the bootstrap rejects a missing trusted TLS verifier before invoking the factory.
- Verify the bootstrap rejects a missing shared authentication rate limiter before invoking the factory.
- Verify an incomplete adapter returned by the factory is rejected rather than composed into the runtime.
- Keep the test factory local and deterministic; no network discovery, credentials, or real provider are used.

## Verification boundary

The tests assert ordering and fail-closed behavior at the bootstrap boundary. They do not start a production runtime or connect to a persistent database. Existing runtime composition tests use an in-memory fake pool.

## Explicit non-actions and remaining gates

- No real OIDC issuer, client registration, or provider secret configured.
- No staging or production server started.
- No persistent database, migration, Railway resource, or deployment created.
- Phase 241 Railway ingress trust review remains a deployment gate.
- Provider execution, GitHub writes, workers, merge, and deployment remain disabled.
- This change is a Draft review artifact; it does not authorize merge or deployment.
