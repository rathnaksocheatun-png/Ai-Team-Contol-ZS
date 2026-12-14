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
GET /health only. Other routes return 404. Provider management controller functions exist but are not mounted as HTTP routes because production authentication, database, vault, and request protections are not configured.

## Phases
- Phase 5: task lifecycle domain and proposed PostgreSQL schema.
- Phase 6: provider-neutral architecture.
- Phase 7: credential lifecycle service.
- Phase 8: AES-256-GCM vault adapter and trusted-principal boundary.
- Phase 9: PostgreSQL user/profile adapters and verified-auth integration seam.
- Phase 10: fixed-endpoint adapters for OpenAI, Anthropic, Gemini, and DeepSeek plus a backend gateway.
- Phase 11: owner-scoped provider management controller boundary and normalized generation API contract.
- Phase 15: PostgreSQL encrypted-secret storage adapter and a fail-closed production composition root for the existing auth, vault, provider, and HTTP layers.

Phase 10/11 tests use mock dependencies; they do not call external AI services. New/replaced credentials remain unverified until a real provider verification workflow is implemented.

Keep credentials backend-only. Never use an in-memory test store for real credentials. Production requires a maintained identity provider, durable vault/KMS key lifecycle, database, TLS, CSRF/origin controls, request-size limits, rate limits, usage limits, audit logging, and security review.

## Not implemented
Production login/session issuance, OIDC signature verification library integration, GitHub App authorization, cloud database provisioning and migration execution, KMS/master-key lifecycle, API-key UI activation, task workers, merge, or deployment. Phase 15 provides injectable runtime composition only; it does not supply those external services.
