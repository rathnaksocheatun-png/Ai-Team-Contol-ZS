# AI Team Control Center

Secure-first multi-AI workspace for ChatGPT, Claude, Gemini, DeepSeek and Grok, with explicit GitHub account and repository selection.

## Implemented

- Same-origin dark/green dashboard with Build, Design Slide and Train AI sections.
- PostgreSQL-backed sessions, one-time OAuth transaction storage, hashed-scope rate limiting, and atomic owner/session-bound operations.
- GitHub App user authorization-code flow with PKCE, session rotation, account linking, logout, encrypted access/refresh tokens, and accessible repository listing.
- AES-256-GCM encrypted storage for provider API keys. Keys are owner/provider/credential-bound and never returned to the browser.
- Fixed-endpoint provider adapters for all five AI vendors, with unit tests for request/response parsing and sanitized errors.
- Private Train AI notes stored in PostgreSQL with owner-scoped reads, updates and deletion.
- Security headers, same-origin checks, CSRF checks on state-changing routes, bounded JSON bodies, no-store API responses, and shared PostgreSQL-backed rate limits for OAuth starts, provider credential writes, and task submissions.
- Durable owner-scoped task queue with idempotent submission, task status/version tracking, cancellation, audit events, plan-digest binding and guarded approval transitions. Tasks are saved as queued; no planner or worker consumes them yet.
- GitHub Actions quality workflow runs syntax checks and tests.

## Deliberately disabled / not finished

This repository is not yet a production-complete AI coding agent.

- AI provider execution endpoint returns 503 until durable per-owner quotas, spend controls, concurrency limits, usage accounting and audit logging are implemented. Provider keys may be stored encrypted, but no AI calls are made from the app.
- Build validates and persists tasks in a private PostgreSQL queue after checking the selected linked GitHub account and that the account has repository push permission. Tasks remain queued; no AI planner, repository file changes, code execution, branch creation or pull request creation is active.
- Design Slide is a UI preview. PDF/PPTX parsing, slide redesign and export are not implemented.
- Train AI personal notes work when PostgreSQL is configured. Admin-only shared training, embeddings and retrieval are not implemented.
- GitHub account linking and repository listing are implemented. Branch/commit/PR creation and isolated worker execution are not implemented.
- No automatic merge or deployment is configured.

## Local development

Requires Node.js 22+ and npm. A production container definition is included in `Dockerfile`. Run `npm run migrate` with the migration database URL before starting the app; the runtime database role does not need DDL permissions.

```sh
npm install
npm run check
npm test
npm start
```

Open http://127.0.0.1:3000. Without environment configuration, the app runs in preview mode; authentication and persistent features remain disabled.

## Required deployment configuration

See [docs/setup.md](docs/setup.md). Do not commit secrets.

- `DATABASE_URL`: PostgreSQL connection string.
- `CREDENTIAL_ENCRYPTION_KEY`: canonical base64 for exactly 32 random bytes.
- `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`, `GITHUB_APP_CALLBACK_URL`: GitHub App user authorization.
- `DATABASE_SSL=require` in production.

## API overview

- `GET /`: dashboard.
- `GET /api/health`: backend and feature readiness.
- `GET /api/providers`: provider metadata and saved-key readiness (never returns keys).
- `GET /auth/github/start`, `GET /auth/github/callback`: GitHub OAuth/PKCE.
- `GET /api/me`: current signed-in owner and linked account metadata.
- `GET /api/github/repos?accountId=...`: repositories for an explicitly linked GitHub account.
- `POST|DELETE /api/providers/:provider/credential`: encrypted owner-scoped API-key management.
- `POST /api/providers/:provider/chat`: intentionally disabled until cost and audit controls exist.
- `GET|POST /api/training/notes`, `DELETE /api/training/notes/:id`: private owner-scoped notes.
- `POST /api/tasks/validate`: preflight validation.
- `POST /api/tasks`: persist a validated task to the owner-scoped queue after account/repository permission checks.
- `GET /api/tasks`, `GET /api/tasks/:id`: list and retrieve only the signed-in owner's tasks.
- `POST /api/tasks/:id/cancel`: cancel a task before a terminal state.

## Security design

See [docs/security-and-auth-design.md](docs/security-and-auth-design.md) for trust boundaries, threat model and release gates.


## Security foundations added for the next release gate

- A Docker sandbox runner requires an immutable image digest and applies no-network, read-only-root, non-root, dropped capabilities, no-new-privileges, PID/memory/CPU limits, bounded output and execution timeout. It is not enabled or connected to a task worker by default.
- A GitHub repository workflow adapter creates an isolated branch, commit and draft pull request only after a server-side approval callback confirms the exact task version and digest. The repository output worker reads only owner/task/version-bound artifacts from a private server-side artifact store. It refuses workflow-file changes, enforces file limits, checks repository push permission, and never merges or deploys. The private artifact store and worker runtime still need deployment wiring.
- Design Slide intake validates PDF/PPTX signatures and size, and its pipeline contract requires exact preservation of extracted source text plus renderer confirmation of requested animations. Trusted PDF/PPTX extraction and rendering adapters are not wired yet.
- A manual Staging smoke workflow checks PostgreSQL readiness, GitHub OAuth/PKCE start, provider catalog and the execution-off safety gate. It does not deploy or complete the interactive OAuth callback.

See [docs/setup.md](docs/setup.md) for the remaining manual setup gates.
