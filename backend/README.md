# Backend — security foundation

The backend remains a minimal Node.js HTTP service with no third-party runtime dependencies.

## Run locally

Requirements: Node.js 20 or newer.

```sh
cd backend
npm test
npm start
```

The service binds to `127.0.0.1:3000` by default. Check `http://127.0.0.1:3000/health`.

## Current API surface

- `GET /health` — basic process health only.
- All other routes return `404`; non-GET methods on `/health` return `405`.

Security headers, no-store caching, request/header timeouts, and a conservative default loopback bind are enabled. The service does not accept task descriptions, account selections, repository changes, file uploads, or credentials.

## Authentication and GitHub authorization

See [AUTHORIZATION_DESIGN.md](./AUTHORIZATION_DESIGN.md) for the Phase 4 design. It is a specification only: login, OAuth, sessions, GitHub App installation, token storage, and approval endpoints are not implemented.

## Explicitly not implemented

- User login, sessions, OAuth, GitHub App installation, or multi-account authorization.
- AI provider adapters or API keys.
- Task queue, persistent task history, approval records, or cancellation.
- Repository writes, branch creation, pull requests, merge, or deployment.
- Production CORS policy, rate limiting, audit logging, or database storage.

These must be designed, implemented, tested, and reviewed before enabling public task endpoints. Provider credentials and GitHub private keys must remain in a trusted server-side secret manager; never place them in browser code, committed files, or workflow logs. Use least privilege and obtain appropriate adult review before enabling paid services or billing.
