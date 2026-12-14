# Backend — Phase 3 security foundation

This phase adds a deliberately small Node.js HTTP service with no third-party runtime dependencies.

## Run locally

Requirements: Node.js 20 or newer.

```sh
cd backend
npm test
npm start
```

The service binds to `127.0.0.1:3000` by default. Check `http://127.0.0.1:3000/health`.

To bind to another interface, set `HOST` and `PORT` explicitly. Do not expose this scaffold directly to the public internet. A future hosted deployment must use a reviewed TLS-terminating reverse proxy, authentication, origin policy, monitoring, and rate limiting before any task or credential endpoints are added.

## Current API surface

- `GET /health` — basic process health only.
- All other routes return `404`; non-GET methods on `/health` return `405`.

Security headers, no-store caching, request/header timeouts, and a conservative default loopback bind are enabled. The service does not accept task descriptions, account selections, repository changes, file uploads, or credentials.

## Explicitly not implemented

- User login, sessions, OAuth, GitHub App installation, or multi-account authorization.
- AI provider adapters or API keys.
- Task queue, persistent task history, approval records, or cancellation.
- Repository writes, branch creation, pull requests, merge, or deployment.
- Production CORS policy, rate limiting, audit logging, or database storage.

These must be designed and reviewed before enabling public task endpoints. Provider credentials and GitHub private keys must remain in a trusted server-side secret manager; never place them in browser code, committed files, or workflow logs. Use least privilege and obtain appropriate adult review before enabling paid services or billing.
