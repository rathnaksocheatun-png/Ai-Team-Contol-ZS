# Backend — security and integration foundations

## Run locally
Node.js 20 or newer.
```sh
cd backend
npm test
npm start
```
Server binds to 127.0.0.1:3000. Check /health.

## Current HTTP API
GET /health only. Other routes return 404. No login, credential, provider, or task API is enabled.

## Phases
- Phase 5: task lifecycle domain, tests, proposed PostgreSQL schema.
- Phase 6: provider catalog, adapter contract, safe profile domain.
- Phase 7: credential lifecycle service (test vault only).
- Phase 8: AES-256-GCM vault adapter, trusted-principal boundary, provider-profile metadata migration, and tests.

VAULT_MASTER_KEY must come from a server-side secret manager. Durable storage and authentication middleware are not implemented. Never use the in-memory test store for real credentials.

## Not implemented
Login/sessions/OAuth, GitHub App authorization, durable vault/KMS/key rotation, database connection, migration execution, provider HTTP routes, API-key UI, provider verification, real AI calls, task workers, merge, or deployment.

Keep secrets backend-only. Never expose credentials in frontend code, logs, GitHub Actions, or committed files. Do not expose this scaffold publicly before security review and production controls.
