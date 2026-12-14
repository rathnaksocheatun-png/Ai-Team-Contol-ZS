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
- User alone approves PR merges and deployments. Never merge or deploy automatically.
- Stop scheduling AI work when the task completes.
- Keep provider credentials and GitHub authorization tokens on a trusted backend.
- Obtain appropriate adult review before enabling paid services or billing.

## Current status
Phase 10 adds server-side provider adapters and a gateway with mock tests. It does not enable HTTP routes, production login, database connections, a durable vault, or real AI API requests. No provider credentials are needed for this phase. No billing is enabled and no deployment is performed.

## Run locally
Node.js 20 or newer.
```sh
cd backend
npm test
npm start
```
Then open http://127.0.0.1:3000/health. This project intentionally does not deploy anything.
