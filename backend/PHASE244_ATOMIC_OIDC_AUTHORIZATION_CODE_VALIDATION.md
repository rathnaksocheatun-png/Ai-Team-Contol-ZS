# Phase 244 — Atomic OIDC authorization-code validation boundary

Status: implementation-interface refactor and deterministic tests. No live OIDC provider, secret, database, deployment, or external identity connection is used.

## Changes

- Replace the split `exchangeCode` + `verifyIdToken` callbacks with one `completeAuthorizationCode` adapter.
- The adapter receives the callback URL, redirect URI, PKCE verifier, expected state, expected nonce, client ID, and issuer in one invocation.
- The staging runtime now requires one `completeOidcAuthorizationCode` adapter and passes the configured client secret only to that trusted adapter.
- The login flow accepts only a claims object returned by the complete adapter. A raw ID-token string is rejected and cannot be used as identity proof.
- Preserve browser-bound state comparison, atomic one-time transaction consumption, encrypted PKCE verifier storage, nonce and claim policy checks, account authorization, and session issuance.
- Preserve the actual callback query string when the HTTP request target is available; validate its origin, path, code, and state against the configured callback.
- Keep the existing staging runtime shutdown lifecycle and privileged capability flags disabled.

## Validation

- Deterministic unit tests verify that callback URL, verifier, state, and nonce are delivered together to the adapter.
- Tests reject raw ID-token strings and preserve negative cases for state mismatch, replay, expiry, nonce mismatch, audience/authorized-party mismatch, stale token time, and denied identity.
- Runtime composition tests require the single adapter and keep provider/GitHub/worker/merge/deployment capabilities disabled.
- GitHub Actions results are authoritative; this document does not claim tests passed before the workflow reports success.

## Explicit boundary

This phase does not add or hand-write a package lock. The actual `openid-client@6.9.1` adapter and exact npm lockfile must be generated in a reproducible Node/npm environment in a later phase. Until then, the injected adapter contract is not a production OIDC implementation.

No OIDC client registration, client secret, Railway resource, staging server, persistent database migration, merge, deployment, provider execution, GitHub write, or worker is enabled. Railway ingress trust verification from Phase 241 remains a deployment gate.
