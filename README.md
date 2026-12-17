# AI Team Control Center

A secure-first foundation for a multi-AI workspace coordinating ChatGPT, Claude, Gemini, DeepSeek, and Grok against a manually selected GitHub account and repository.

## Current implementation

- Dark/green workspace dashboard served by the Node.js backend at the same origin.
- Build, Design Slide, and Train AI tabs. Build task preflight is connected; Design Slide processing and Train AI persistence are preview-only.
- Node.js 22 backend using built-in modules only.
- Security headers, same-origin checks, bounded JSON request bodies, no-store API responses, health and provider catalog endpoints.
- Task preflight validates the explicitly selected GitHub account, repository, task description, and submission approval. It does not execute the task.
- Provider catalog for ChatGPT, Claude, Gemini, DeepSeek, and Grok. All providers remain disconnected and no AI API calls are made.
- AES-256-GCM provider-secret envelope primitive with random nonces and owner/provider/credential-bound authenticated data. Not wired to persistence.
- Deterministic task approval digest bound to owner, selected GitHub account, repository, task ID/version, and canonical plan. This is not itself a stored approval record.
- Explicit task lifecycle transition rules with an approval gate before execution.
- Secure/HttpOnly/SameSite cookie, session-bound CSRF, session lifecycle, OAuth state, PKCE, nonce, and one-time OAuth transaction primitives.
- OAuth transaction consumption requires atomic session-bound compare-and-delete; wrong-session callbacks cannot consume another browser's transaction. Session rotation requires atomic owner-bound consume, preventing concurrent rotations from creating multiple successor sessions.
- Tests for HTTP behavior, account-bound preflight, task transitions, provider metadata, migration integrity, and security primitives.
- GitHub Actions runs syntax checks and tests for pull requests, with manual workflow dispatch also available.
- Security design and release gates: [docs/security-and-auth-design.md](docs/security-and-auth-design.md).

## Important limitations

This is not a completed AI control center. GitHub App OAuth and multi-account connection, production shared persistence, encrypted provider-secret storage, live provider adapters, durable task queue, runtime cancellation, isolated code execution, GitHub branch/commit/PR workflow, and end-to-end security tests remain unimplemented.

A PostgreSQL adapter is included for durable sessions, OAuth transactions, linked GitHub identities, encrypted provider credentials, and owner-scoped private training notes. It is enabled only when DATABASE_URL and the required secret configuration are supplied.\n\nThe GitHub App OAuth flow is implemented as a backend-only authorization-code/PKCE exchange; it is disabled until the GitHub App client ID, secret, callback URL, database, and credential-encryption key are configured.\n\nThe Build API only validates a request. It does not call an AI provider, access GitHub, create a branch, execute code, or start a background job. Provider credential management is available through authenticated, CSRF-protected endpoints. Keys are encrypted with AES-256-GCM before persistence and never returned to the browser. Fixed-endpoint adapters are available for all five providers. Private Train AI notes are stored with owner-scoped queries. The Design Slide panel remains a visual preview; slide processing is not implemented. No merge or deployment automation exists.

## Local development

Requires Node.js 22 or newer.

```sh
npm run check
npm test
npm start
```

Open http://127.0.0.1:3000 after starting the server.

Available endpoints:

- `GET /` — workspace dashboard.
- `GET /api/health` — service status.
- `GET /api/providers` — provider metadata and connection state.
- `POST /api/tasks/validate` — validates a task request only.

Example preflight JSON:

```json
{
  "account": "your-github-account",
  "repository": "organization-or-owner/repository",
  "task": "Describe the requested work",
  "approved": true
}
```

Preflight success is not approval to execute a real GitHub or AI operation.

## Next milestones

1. Select and provision a production shared database and secret manager.
2. Implement least-privilege GitHub App authentication and explicit account/repository selection.
3. Add encrypted provider-secret storage and audited adapters for all five AI providers.
4. Add durable task lifecycle, idempotency, cancellation, and approval records.
5. Add isolated code execution and read-only verification first.
6. Add branch and pull-request creation only after review gates are enforced.
7. Complete integration/security testing before deployment.
