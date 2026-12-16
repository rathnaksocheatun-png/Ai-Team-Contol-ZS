# Phase 243 — Maintained OIDC client integration contract

Status: architecture contract only. No package dependency, runtime adapter, secret, OIDC client registration, or network connection is added in this phase.

## Selected library

Use the maintained ESM package `openid-client` at the exact reviewed version `6.9.1`, subject to a fresh version/security review when implementation begins. The project targets Node.js 20+ and ESM, which matches the library's stated runtime requirements.

Do not use the legacy v5 API. Do not implement JWT/JWS signature verification, JWKS rotation, discovery, token exchange, or nonce checking by hand.

## Required flow

1. At bootstrap, call `discovery(new URL(OIDC_ISSUER), clientId, clientMetadata, ClientSecretBasic())` and require the discovered issuer to equal the configured issuer exactly. Use the discovered authorization endpoint; do not accept an independently configured endpoint that can disagree with discovery.
2. Require HTTPS issuer and endpoints, reject credentials/fragments, and apply bounded network timeouts and response-size limits to discovery and token exchange.
3. For each login, generate independent cryptographically random state, nonce, and PKCE verifier. Store state hash, nonce, verifier (encrypted at rest), issuer, creation time, and expiry in the existing atomic one-time PostgreSQL transaction store.
4. Build the authorization URL using the discovered configuration with `response_type=code`, `scope=openid profile email`, the exact registered redirect URI, state, nonce, S256 code challenge, and `code_challenge_method=S256`.
5. On callback, compare browser state and query state in constant time, consume the stored transaction exactly once, reject duplicate/missing/expired values, and pass the callback URL plus PKCE verifier, expected state, expected nonce, and `idTokenExpected: true` to `authorizationCodeGrant`.
6. Accept identity claims only from the library's validated token response (the `claims()` helper after successful authorizationCodeGrant). Independently enforce exact issuer, client audience/authorized-party rules, non-empty subject, integer issued/expiry times, expiry, and a bounded token age before mapping to an application account.
7. Do not accept a caller-supplied ID-token string as proof. Do not split token exchange and token verification into adapters that lose the validated token-response context. Refactor the current login-flow interface so one maintained-library adapter performs the code exchange and ID-token validation together and returns only validated claims.
8. Keep account linking policy explicit. A verified issuer+subject pair is the external identity key; never identify accounts by unverified email alone.

## API contract verified against upstream documentation

The v6 API exposes:
- `discovery(server, clientId, metadata?, clientAuthentication?, options?)`
- `ClientSecretBasic()` as a client authentication method
- `buildAuthorizationUrl(configuration, parameters)`
- `authorizationCodeGrant(configuration, currentUrl, checks)`
- authorization checks including `pkceCodeVerifier`, `expectedState`, `expectedNonce`, and `idTokenExpected`
- validated token-response claims through `tokens.claims()`

The authorization-code grant performs authorization-response validation and token exchange. When expectedNonce is supplied, an ID Token is required and nonce validation is performed by the library.

## Implementation requirements before merge

- Add `openid-client@6.9.1` as an exact dependency and generate the lockfile using npm in a reproducible Node 24 environment. Never hand-author a package lock.
- Add a small adapter module with dependency injection around discovery and token exchange for deterministic tests.
- Test valid callback, wrong state, replayed state, wrong nonce, wrong issuer, wrong audience/authorized party, expired/future token, missing ID Token, invalid signature, unknown signing key, key rotation, discovery issuer mismatch, unsupported signing algorithm, token endpoint failure, and network timeout.
- Use a local test OIDC provider or controlled mocked fetch responses; never send real credentials or production tokens to tests.
- Redact authorization codes, state, nonce, verifier, ID tokens, client secrets, and session tokens from logs and error messages.
- Discovery and signing keys must be refreshed safely; do not cache keys forever or bypass issuer checks during rotation.
- Preserve the existing encrypted PKCE verifier storage, one-time state consumption, secure cookies, CSRF, and server-side session revocation.
- The runtime must not become deployable until the Railway ingress gate in Phase 241 is closed by evidence from the actual topology and a reviewed request-trust adapter is available.

## Current blockers and explicit non-actions

- The existing `createOidcLoginFlow` has separate `exchangeCode` and `verifyIdToken` callbacks. That interface must be refactored before it can safely pass validated response context through `openid-client`.
- The repository currently has no `openid-client` runtime dependency or lockfile.
- There is no real OIDC client registration, issuer secret, staging server, PostgreSQL pool bootstrap, or Railway environment.
- Do not create or request real secrets in chat. Do not create infrastructure or deploy in this phase.
- No migration, merge, provider execution, GitHub write, worker, or deployment is performed.

## Exit criteria

The adapter implementation is complete only when the exact dependency and lockfile are committed, all negative OIDC tests pass, PostgreSQL state-replay tests pass, and the staging runtime receives only library-validated claims. The adapter remains unwired to a live environment until the Phase 241 ingress gate is independently satisfied.
