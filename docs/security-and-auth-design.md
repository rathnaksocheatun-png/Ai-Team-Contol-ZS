# Security and Authentication Design

Status: security design baseline with a backend implementation in progress. PostgreSQL session/identity/credential/training stores and GitHub OAuth/PKCE routes exist, but live operation requires deployment configuration and integration review. AI provider adapters are implemented; provider execution remains disabled.

## Protected assets

- GitHub App installation and user access tokens.
- AI provider API credentials for OpenAI, Anthropic, Google, DeepSeek, and xAI.
- User identity, connected GitHub accounts, repository selections, and task history.
- User-uploaded source files and generated artifacts.
- Approval records, task logs, and audit events.

## Trust boundaries

1. Browser to application backend: browser input is untrusted. The browser must never receive provider API keys, GitHub access tokens, encryption keys, or privileged installation credentials.
2. Backend to GitHub: use a GitHub App with the narrowest practical repository permissions. Bind every operation to the signed-in user, selected installation/account, and explicitly selected repository.
3. Backend to AI providers: call only fixed provider endpoints through server-side adapters. Never accept an arbitrary URL from a task prompt as a provider endpoint.
4. Worker to source code: treat repositories, archives, uploaded files, build scripts, and model-generated code as hostile input. Do not execute them in the web process.
5. Persistent store to application: enforce owner IDs and foreign-key consistency at the data layer, not only in UI filters.

## Authentication direction

- Prefer GitHub App user authorization and installation selection over a broad personal access token.
- Use OAuth state and PKCE where supported, short-lived server-side sessions, HttpOnly cookies, Secure cookies, and SameSite=Lax or stricter. The current modules provide OAuth transaction generation/validation, atomic one-time transaction storage, and a session service for creation, lookup, CSRF verification, owner-bound rotation, and revocation. PostgreSQL storage and the HTTP GitHub OAuth callback/login routes are wired into production startup when deployment configuration is present. The repository has not yet been connected to a provisioned database; automated tests use fake/in-memory adapters and do not replace live PostgreSQL integration tests.
- Rotate session identifiers after login and privilege changes. Support logout and server-side revocation. Host-prefixed cookies must retain the Secure attribute; do not weaken it for local development.
- Store multiple connected GitHub identities separately and require an explicit account and repository choice for every task.
- Never infer a target repository from the last-used account when a task is submitted.

## OAuth transaction handling

- Generate unpredictable state, PKCE verifier, and nonce values independently for every authorization attempt.
- Use S256 for the PKCE challenge; never accept a plain verifier challenge.
- Start authorization through a same-origin POST protected by the initiating session's CSRF token. The OAuth callback is a cross-site top-level GET by design; it is exempted from the same-origin header check only because state, PKCE, and the initiating session are validated before token exchange. Never add a user-controlled redirect target.
- Bind the transaction to the initiating browser session and intended GitHub App/client configuration in the server-side store.
- Expire transactions quickly and consume them atomically exactly once before exchanging an authorization code.
- Validate the callback state, redirect URI, issuer/client context, and any supported nonce before establishing a session.
- The transaction-service adapter contract requires atomic `putIfAbsent` and `takeIfSession(key, sessionId)` operations. A PostgreSQL implementation exists in `backend/storage/postgres.mjs`; its conditional `DELETE ... RETURNING` performs session matching and consume atomically. It stores only a SHA-256 digest of state as the lookup key. A wrong-session callback cannot delete another browser's transaction. GitHub OAuth authorization-code/PKCE routes, account linking, encrypted token storage, repository listing, and session rotation are implemented. They remain disabled until DATABASE_URL, GitHub App client ID/secret/callback URL, and the credential encryption key are configured and verified in the deployment environment. Never use a process-local store in a multi-instance or production deployment.

## Provider credential protection

- Accept credentials only through an authenticated server-side settings flow.
- Encrypt secrets before persistence with authenticated encryption (AES-256-GCM or an equivalent vetted envelope-encryption design).
- Keep the master encryption key in the deployment secret manager, separate from the database. Never commit it or put it in browser configuration.
- Bind each encrypted secret to owner ID, provider ID, and credential record ID using authenticated additional data.
- Never return ciphertext, plaintext, key material, or raw provider error bodies to the browser.
- Provide explicit delete/rotate operations and audit metadata without logging secret values.
- Provider calls are deliberately disabled in the HTTP API until authorization, encryption, durable per-user/provider quotas, cost ceilings, concurrency controls, timeouts, and audit logging have passed review. Provider keys may be saved encrypted, but the chat route currently returns 503.
- Provider adapters use fixed HTTPS endpoints, validate model/prompt/key input, enforce a bounded request timeout, cap successful JSON responses at 1 MiB, and return sanitized provider errors. Provider execution remains disabled at the HTTP boundary until cost and audit gates are complete.


## Task execution controls

- A task is persisted as queued only after the signed-in owner explicitly selects a linked GitHub account and a repository with push permission. The queue is owner-scoped, idempotent, versioned, cancellable, and writes audit metadata. The storage layer supports guarded queued -> planning -> awaiting_approval -> approved transitions and plan-digest binding, but no planner or worker currently consumes queued tasks. The HTTP API currently exposes create/list/get/cancel only.
- Approval must be a server-verified record bound to the exact plan digest, repository, account, and task version. A changed plan invalidates approval.
- Use idempotency keys and durable state transitions to prevent duplicate worker execution.
- Cancellation must revoke the worker lease and prevent new side effects where possible.
- Run code in an isolated, short-lived worker with no production credentials, restricted network egress, CPU/memory/time limits, and a disposable filesystem.
- Start with read-only repository analysis. Branch creation and pull-request creation require separate policy checks.
- No automatic merge and no automatic deployment.

## Abuse cases and required controls

| Threat | Required control |
|---|---|
| Prompt injection in repository content | Treat repository text as data; tool permissions are enforced outside model prompts |
| Cross-user repository access | Owner-scoped authorization on every query and GitHub operation |
| Stolen browser session | HttpOnly/Secure cookies, CSRF defenses, short session lifetime, revocation |
| Secret leakage through logs | Structured redaction, no raw provider responses, secret scanning |
| Malicious generated code | Isolated worker, restricted egress, resource limits |
| Duplicate or replayed task | Idempotency key, task version, approval digest |
| Cost exhaustion | Per-user/provider quotas, budgets, timeout, concurrency limits |
| Request flooding | Shared PostgreSQL-backed owner-scoped rate limits on OAuth starts, provider credential writes, and task submissions |
| Confused-deputy repository selection | Explicit account/repository binding in each approved task |
| Supply-chain compromise | Dependency pinning, lockfile review, secret scanning, CI security checks |

## Release gates

Do not enable live authentication or provider calls until all of the following exist and are tested:

1. Threat-model review and data-retention policy.
2. Provisioned PostgreSQL with backups/TLS/least-privilege roles, plus deployment verification of atomic OAuth transaction consumption, session storage, GitHub token exchange, HTTP callback, and end-to-end CSRF enforcement/revocation tests.
3. GitHub App permissions reviewed against actual operations. Task queue creation requires repository visibility; write permission is checked again before any future branch/PR worker.
4. Encrypted provider/GitHub secret storage with rotation, access isolation, owner-scoped reads, and delete tests. Provider keys are AES-256-GCM encrypted and scoped by owner/provider/credential; operational key rotation and audit records remain to be implemented.
5. Durable task and approval storage with owner-consistency constraints.
6. Worker isolation and network egress policy.
7. Audit logging, per-provider quotas, spend caps, concurrency limits, and incident response. Shared request rate limits are implemented for OAuth starts, provider credential writes, and task submissions, but they do not replace provider spend controls.
8. Automated integration and security tests.

## Open architecture decision

The application uses PostgreSQL for shared durable storage and requires a deployment secret manager for GitHub App credentials and the credential encryption key. Provision these secrets only in the deployment environment; never commit them or place them in browser configuration.
