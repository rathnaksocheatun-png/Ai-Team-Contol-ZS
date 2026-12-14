# Phase 20 — Login UI and authentication hardening

- OIDC state is also held in a short-lived host-only `__Host-ai-team-login` cookie (Secure, HttpOnly, SameSite=Lax, Path=/, no Domain).
- The callback compares query state to the browser cookie in constant time before consuming the one-time server transaction. A different browser cannot complete the login transaction.
- Callback clears the transient login cookie while preserving the separate session Set-Cookie header. Session cookies remain HttpOnly and are never read by browser JavaScript.
- `GET /auth/status` returns only an authenticated boolean; `POST /auth/logout` requires exact same-origin validation.
- The browser UI uses same-origin fetch and redirects to the OIDC login endpoint. It does not use localStorage, sessionStorage, or expose tokens.
- Production composition requires an injected asynchronous `authRateLimiter({request, action})` function. It must enforce per-IP and per-account limits using an edge or shared store; a denial returns HTTP 429.
- A deployment must still provide a real OIDC provider, maintained code-exchange and cryptographic ID-token/JWKS verifier adapters, PostgreSQL, HTTPS/TLS, origin controls, and a shared rate limiter. No live identity provider or production secret was configured in this phase.
