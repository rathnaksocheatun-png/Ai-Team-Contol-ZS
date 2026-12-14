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
- Phase 5: task lifecycle domain and proposed PostgreSQL schema.
- Phase 6: provider-neutral architecture.
- Phase 7: credential lifecycle service.
- Phase 8: AES-256-GCM vault adapter and trusted-principal boundary.
- Phase 9: PostgreSQL user/profile adapters and verified-auth integration seam.
- Phase 10: fixed-endpoint adapters for OpenAI, Anthropic, Gemini, and DeepSeek plus a backend gateway.

Phase 10 tests use mock fetch; they do not call external AI services. The gateway requires a trusted user identity, an enabled/ready provider profile, and a server-side vault. No provider API routes are enabled.

Keep credentials backend-only. Never use an in-memory test store for real credentials. Production requires a maintained identity provider, durable vault/KMS key lifecycle, database, TLS, CSRF/origin controls, rate limits, usage limits, and security review.

## Not implemented
Production login/sessions/OAuth, GitHub App authorization, durable vault/KMS/key rotation, database provisioning or migration execution, provider HTTP routes, API-key UI, provider verification, task workers, merge, or deployment.
