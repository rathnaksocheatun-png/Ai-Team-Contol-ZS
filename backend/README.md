# Backend — security and task foundation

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

## Phase 5 task foundation

- `task-domain.mjs` — pure task validation, approval binding, and lifecycle transition rules.
- `task-domain.test.mjs` — tests for account/repository/plan binding and lifecycle rules.
- `migrations/001_initial_schema.sql` — PostgreSQL schema proposal, not yet applied.
- `TASK_DATA_MODEL.md` — lifecycle and persistence notes.

The task module does not persist data or run background jobs. The SQL migration is not connected to a database.

## Authentication and GitHub authorization

See [AUTHORIZATION_DESIGN.md](./AUTHORIZATION_DESIGN.md). It is a specification only: login, OAuth, sessions, GitHub App installation, token storage, and approval endpoints are not implemented.

## Explicitly not implemented

- User login, sessions, OAuth, GitHub App installation, or multi-account authorization.
- Database connection, migrations, persistence, or background workers.
- AI provider adapters or API keys.
- Repository writes, merge, or deployment.

Keep credentials on a trusted server-side secret manager. Never place them in browser code, committed files, or workflow logs. Do not expose this scaffold publicly before production authentication, TLS, origin policy, rate limiting, monitoring, and secret management are implemented and reviewed.
