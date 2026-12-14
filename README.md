# AI Team Control Center

Standalone web dashboard and GitHub Actions starter for coordinating ChatGPT, Claude, Gemini, and DeepSeek on explicitly selected GitHub repositories.

## Structure
- web/ — dashboard preview, not yet connected to AI providers or GitHub.
- backend/ — Node.js security foundation, task lifecycle, provider adapter contract, credential service, encrypted-vault adapter, and authentication boundary.
- backend/AUTHORIZATION_DESIGN.md — sign-in, GitHub account, and approval security.
- backend/TASK_DATA_MODEL.md — task lifecycle and database design.
- backend/AI_PROVIDER_ARCHITECTURE.md — user-managed provider architecture.
- backend/SECURE_API_KEY_MANAGEMENT.md — credential lifecycle requirements.
- backend/ENCRYPTED_VAULT_AND_AUTH_BOUNDARY.md — Phase 8 vault and identity boundary.
- backend/migrations/ — proposed PostgreSQL schemas, not applied.

## Safety and approvals
- Workflow is manually started and only validates/records a task request.
- Select GitHub account and repository explicitly for every run.
- Approval binds user, account, repository, and plan; changes require fresh approval.
- User alone approves PR merges and deployments. Never merge or deploy automatically.
- Stop scheduling AI work when the task completes.
- Keep provider credentials and GitHub authorization tokens on a trusted backend.
- Obtain appropriate adult review before enabling paid services or billing.

## Current status
Phase 8 adds an AES-256-GCM vault adapter, trusted-principal helper, provider-profile metadata migration, and tests. It does not include production authentication, durable vault storage, KMS/key rotation, database connection, credential HTTP endpoints, or real AI calls. The in-memory test store is not for real credentials.

## Run locally
Node.js 20 or newer.
```sh
cd backend
npm test
npm start
```
Then open http://127.0.0.1:3000/health. This project intentionally does not deploy anything.
