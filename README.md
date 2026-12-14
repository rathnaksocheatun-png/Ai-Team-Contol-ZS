# AI Team Control Center

Standalone web dashboard and GitHub Actions starter for coordinating ChatGPT, Claude, Gemini, and DeepSeek on explicitly selected GitHub repositories.

## Structure
- web/ — dashboard preview, not yet connected to AI providers or GitHub.
- backend/ — Node.js security foundation, task lifecycle, provider credential/vault abstractions, PostgreSQL adapters, and AI provider adapters.
- backend/AUTHORIZATION_DESIGN.md — authentication and GitHub authorization design.
- backend/TASK_DATA_MODEL.md — task lifecycle and database design.
- backend/AI_PROVIDER_ARCHITECTURE.md — user-managed provider architecture.
- backend/SECURE_API_KEY_MANAGEMENT.md — credential lifecycle requirements.
- backend/ENCRYPTED_VAULT_AND_AUTH_BOUNDARY.md — Phase 8 vault boundary.
- backend/AUTH_DATABASE_INTEGRATION.md — Phase 9 identity/database adapters.
- backend/AI_PROVIDER_API_INTEGRATION.md — Phase 10 provider API adapters.
- backend/migrations/ — proposed PostgreSQL schemas, not applied.

## Safety and approvals
- Workflow is manually started; no AI work or repository mutation starts without explicit approval.
- Select GitHub account and repository explicitly for every run.
- Approval binds user, account, repository, and plan; changes require fresh approval.
- User must approve every PR merge; the AI never merges on its own.
- After an approved merge and passing release checks, deployment may run automatically to the explicitly configured hosting target. Production hosting, secrets, and first activation require adult/operator review; never deploy to an unconfigured target.
- Stop scheduling AI work when the task completes.
- Keep provider credentials and GitHub authorization tokens on a trusted backend.
- Obtain appropriate adult review before enabling paid services or billing.

## Current status
Phase 14 adds dependency-injected provider HTTP route mounting with strict Origin checks, secure-transport gating, verified-principal injection, bounded JSON parsing, and route tests. The default server still disables provider routes until production authentication, durable PostgreSQL/vault dependencies, trusted TLS configuration, and an exact frontend Origin are injected. No provider credentials are needed for this phase. No billing is enabled and no deployment is performed.

## Run locally
Node.js 20 or newer.
```sh
cd backend
npm test
npm start
```
Then open http://127.0.0.1:3000/health. Automatic deployment is a planned post-merge workflow and remains disabled until a hosting target, protected environment, and required runtime configuration are reviewed and configured.
