# Backend — security, task, provider, and credential foundations

The backend remains a minimal Node.js HTTP service with no third-party runtime dependencies.

## Run locally
Requirements: Node.js 20 or newer.
```sh
cd backend
npm test
npm start
```
The service binds to 127.0.0.1:3000 by default. Check http://127.0.0.1:3000/health.

## Current API surface
- GET /health — basic process health only.
- All other routes return 404; non-GET methods on /health return 405.

## Phase 5 task foundation
- task-domain.mjs — pure task validation, approval binding, and lifecycle transition rules.
- task-domain.test.mjs — account/repository/plan binding and lifecycle tests.
- migrations/001_initial_schema.sql — PostgreSQL schema proposal, not applied.
- TASK_DATA_MODEL.md — lifecycle and persistence notes.

## Phase 6 provider foundation
- ai-provider-domain.mjs — provider catalog, safe profile projection, explicit selection, bounded request shape, and adapter contract.
- ai-provider-domain.test.mjs — provider domain tests.
- AI_PROVIDER_ARCHITECTURE.md — provider integration design.
No external AI requests are made.

## Phase 7 credential foundation
- provider-credential-service.mjs — dependency-injected add, replace, remove, and safe-list operations.
- provider-credential-service.test.mjs — tests with a fake in-memory vault only.
- SECURE_API_KEY_MANAGEMENT.md — vault, endpoint, rotation, deletion, and security requirements.

No production vault, authentication, database adapter, HTTP endpoints, provider verification, or provider API calls exist yet. Never use the fake vault for real credentials.

## Not implemented
- User login, sessions, OAuth, GitHub App installation, or multi-account authorization.
- Database connection, migrations, persistence, or background workers.
- Production encrypted secret vault or credential HTTP endpoints.
- Real OpenAI, Anthropic, Google, or DeepSeek API adapters.
- Repository writes, merge, or deployment.

Keep credentials on a trusted backend only. Never place them in browser code, committed files, or workflow logs. Do not expose this scaffold publicly before production authentication, TLS, origin policy, rate limiting, monitoring, and secret management are implemented and reviewed.
