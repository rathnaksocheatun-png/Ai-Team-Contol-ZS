# AI Team Control Center

A secure-first foundation for a multi-AI workspace coordinating ChatGPT, Claude, Gemini, and DeepSeek against a manually selected GitHub repository.

## Current implementation

- Existing local-preview dashboard retained.
- Node.js 22 backend foundation using built-in modules only.
- Security headers, same-origin checks, bounded JSON request bodies, and no-store API responses.
- Task preflight validation requires an explicit repository, non-empty task, and approval flag.
- Manual-only GitHub Actions quality workflow.
- Automated tests for task validation and HTTP behavior.

## Important limitations

This is an early foundation, not a completed AI control center. GitHub OAuth and multi-account selection, encrypted provider credential storage, provider adapters, durable task queue, cancellation, code execution sandbox, GitHub branch/commit/PR workflow, and end-to-end tests remain unimplemented.

The task endpoint only validates a request. It does not call an AI provider, access GitHub, create a branch, execute code, or start a background job. The health endpoint explicitly reports that execution and provider connections are disabled.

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

The backend binds to `127.0.0.1` by default. Check `GET /api/health` and submit a preflight request to `POST /api/tasks/validate`. Preflight success is not execution approval for any real GitHub or AI operation.

## Next milestones

1. Define threat model, user identity, session lifecycle, and OAuth account isolation.
2. Implement secure GitHub OAuth with explicit repository scopes and account selection.
3. Add encrypted provider-secret storage and audited provider adapters.
4. Add durable task lifecycle, idempotency, cancellation, and approval records.
5. Add isolated code execution and read-only verification first.
6. Add branch and pull-request creation only after review gates are enforced.
7. Complete integration/security testing before any deployment discussion.
