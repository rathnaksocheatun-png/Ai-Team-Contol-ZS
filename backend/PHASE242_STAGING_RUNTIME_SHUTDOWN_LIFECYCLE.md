# Phase 242 — Staging runtime shutdown lifecycle

Status: implementation and automated tests added; CI verification pending. This phase changes only the staging runtime lifecycle and tests.

## Change

The staging runtime now has a one-way lifecycle:

- `created`: may start once, or be closed without starting.
- `listening`: accepts graceful shutdown.
- `closing`: concurrent close calls share the same promise.
- `closed`: cannot be restarted.

A synchronous listen failure transitions to closed. Closing before listen is safe. Repeated or concurrent close calls are idempotent. The HTTP server's close callback is awaited so in-flight HTTP connections can finish before shutdown resolves.

## Resource ownership

The PostgreSQL pool is injected by the caller and remains caller-owned. `runtime.close()` closes the HTTP listener only; it does not silently end a pool it did not create. The eventual staging bootstrap must own the pool and, during SIGTERM/SIGINT handling, await runtime HTTP shutdown first and then call the pool's `end()` exactly once. That bootstrap is not part of this phase.

## Tests added

- Shutdown before listen is safe and permanently closes the runtime lifecycle.
- Concurrent shutdown calls share one close promise.
- The runtime cannot be restarted after shutdown.
- Existing staging isolation, TLS database check, readiness, OIDC adapter injection, CSRF, and disabled-capability tests remain in place.

## Explicitly not included

- No OIDC network client or ID-token verifier implementation.
- No PostgreSQL Pool construction or package dependency changes.
- No Railway ingress trust adapter; Phase 241 remains the gating decision.
- No runtime migration execution or database provisioning.
- No GitHub writes, provider execution, workers, merge, or deployment.
- No Railway resources created and no persistent database touched.

## Next gate

Before a runnable `staging-server.mjs` is introduced, use a maintained OIDC client with issuer discovery, JWKS signature verification, nonce and PKCE validation, and strict issuer/audience checks. Pin the dependency and generate its lockfile using the package manager in CI or a reproducible build environment; do not hand-author a lockfile or implement JWT signature verification ad hoc. The bootstrap must construct a TLS-verifying PostgreSQL pool, enforce database identity and migration readiness, wire only a reviewed request-trust adapter, and own graceful process shutdown.
