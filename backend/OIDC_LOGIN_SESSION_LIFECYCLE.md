# OIDC login and session lifecycle — Phase 17

## Implemented foundation
- Builds an OIDC Authorization Code request using cryptographically random state and nonce.
- Uses PKCE with S256 and a random verifier.
- Stores only a SHA-256 state lookup key with nonce, verifier, timestamps, and fixed issuer in an injected transaction store.
- Consumes the transaction exactly once and rejects expired or future-dated transactions.
- Exchanges the authorization code through a fixed, injected identity-provider client; no callback-supplied token URL or issuer is accepted.
- Delegates ID-token signature/JWKS validation to a maintained verifier and independently checks issuer, audience, nonce, and subject.
- Issues a server-side session through an injected session service, writes it only through an injected secure-cookie adapter, and revokes/clears it on logout.
- Returns no authorization code, ID token, or session token to the browser-facing result.

## Required production adapters
The host must provide a durable, atomic transaction store with put and single-use consume operations, a maintained OIDC client/token exchange, a maintained cryptographic ID-token verifier, a durable session issuer/revocation service, a secure cookie writer/clearer, and a server-side cookie reader. Cookies must be Secure, HttpOnly, and SameSite with an appropriate Path and short lifetime. Add CSRF protections to state-changing endpoints.

## Not yet connected
This phase does not mount login routes, select a real identity provider, provision a database/session store, configure client credentials, issue cookies itself, implement OAuth discovery/JWKS cryptography, or create the browser login UI. No live identity provider, account, credential, API key, paid service, or provider call was used. Tests use fakes. Review the identity provider official requirements and complete independent security review before real users.

No merge or deployment is performed.

## Phase 40 hardening
- Independently enforce a bounded ID-token issue age after the injected maintained verifier has validated the signature and standard token claims.
- Require the OIDC authorized-party claim to match the client when an ID token has multiple audiences.
- Always attempt to clear the browser session cookie on logout, including when persistent server-side revocation fails. A failed revocation is still surfaced to the caller and must be investigated; cookie clearing alone does not revoke the database session.
- These checks are covered by deterministic tests. Production identity-provider adapters, credentials, database migrations, and live login remain disabled pending security review and explicit deployment approval.
