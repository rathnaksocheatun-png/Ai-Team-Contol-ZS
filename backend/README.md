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
- Phase 6: provider adapter contract.
- Phase 7: credential lifecycle service.
- Phase 8: AES-256-GCM vault adapter and trusted-principal boundary.
- Phase 9: PostgreSQL user/profile adapters and verified-auth context integration seam.

Phase 9 adapters use injected dependencies and fake-pool tests. They do not connect to a database or verify browser sessions by themselves. Existing migrations 001 and 002 must be reviewed and applied manually after a database provider is selected.

Keep credentials backend-only. Never use the in-memory test store for real credentials. Production requires a maintained identity provider, managed database, durable vault/KMS key lifecycle, TLS, CSRF/origin controls, rate limits, audit logging, and security review.

## Not implemented
Production login/sessions/OAuth, GitHub App authorization, durable vault/KMS/key rotation, database provisioning or migration execution, provider HTTP routes, API-key UI, provider verification, real AI calls, task workers, merge, or deployment.
