# AI Team Control Center

A secure-first foundation for a multi-AI workspace coordinating ChatGPT, Claude, Gemini, DeepSeek, and Grok against a manually selected GitHub repository.

## Current implementation

- Existing local-preview dashboard retained.
- Node.js 22 backend foundation using built-in modules only.
- Security headers, same-origin checks, bounded JSON request bodies, and no-store API responses.
- Task preflight validation requires an explicit repository, non-empty task, and approval flag.
- Provider catalog for ChatGPT, Claude, Gemini, DeepSeek, and Grok. It exposes metadata only; all providers remain disconnected and no API calls are made.
- Standalone AES-256-GCM provider-secret envelope primitive with random nonces and owner/provider/credential-bound authenticated data. It is not wired to persistence, sessions, or provider calls.
- Deterministic task approval digest bound to the owner, selected GitHub account, repository, task ID/version, and canonical plan. This digest is not itself an approval signature or a stored approval record.
- Explicit task lifecycle transition rules, including an approval gate before execution.
- Automated tests for task validation, lifecycle transitions, provider metadata, migration catalog integrity, secret-envelope tamper resistance, approval-digest binding, and HTTP behavior.
- Manual-only GitHub Actions quality workflow.
- Security and authentication design documented in [docs/security-and-auth-design.md](docs/security-and-auth-design.md).

## Important limitations

This is an early foundation, not a completed AI control center. GitHub App OAuth and multi-account selection, persistent encrypted provider credential storage, provider adapters, durable task queue, runtime cancellation, isolated code execution, GitHub branch/commit/PR workflow, and end-to-end tests remain unimplemented.

The task endpoint only validates a request. It does not call an AI provider, access GitHub, create a branch, execute code, or start a background job. The task lifecycle module currently validates allowed state transitions only; it is not a persistent queue. The health endpoint explicitly reports that execution and provider connections are disabled.

## Safety rules

- Never place GitHub tokens or AI provider keys in browser JavaScript or commit them to this repository.
- Do not add real credentials until encrypted server-side secret storage and authorization are implemented and reviewed.
- Every task must target an explicitly selected account and repository.
- The complete plan must be approved before any future execution.
- No automatic merge and no automatic deployment.
- Quality workflow is triggered manually with `workflow_dispatch` only.

## Local development

Requires Node.js 22 or newer.

```sh
cp .env.example .env
npm run check
npm test
npm start
```

The backend binds to `127.0.0.1` by default. Available endpoints:

- `GET /api/health` — service status.
- `GET /api/providers` — provider metadata and connection state.
- `POST /api/tasks/validate` — validates a task request only.

Preflight success is not execution approval for any real GitHub or AI operation.

## Next milestones

1. Implement least-privilege GitHub App authentication and explicit account/repository selection.
2. Add encrypted provider-secret storage and audited provider adapters.
3. Add durable task lifecycle, idempotency, cancellation, and approval records.
4. Add isolated code execution and read-only verification first.
5. Add branch and pull-request creation only after review gates are enforced.
6. Complete integration/security testing before any deployment discussion.
