# Phase 23 — GitHub account and repository integration boundary

## Implemented in this phase
- Owner-scoped PostgreSQL reads for connected GitHub App installation accounts.
- A controller that lists the signed-in user's connected accounts and lists repositories only for the account explicitly selected for this run.
- Repository metadata is normalized to ID, full name, privacy flag, and default branch. Installation IDs and credentials are never returned to the browser.
- A GitHub App installation client is injected at runtime; it must mint short-lived installation access tokens just in time and never persist or expose them.
- Account ownership is checked in SQL and again before creating a GitHub client. Revoked and cross-user accounts are not disclosed.

## Required external integration (not activated)
1. Register a GitHub App with minimum repository permissions (Metadata read; Contents/Pull requests only when the user authorizes code changes).
2. Configure a verified GitHub App installation callback/webhook with signature verification, replay protection, and state/CSRF protection. Store only installation metadata and an opaque encrypted vault reference if a long-lived app credential is needed.
3. Implement and inject a maintained GitHub App JWT signer and installation-token client. Tokens must be short-lived, memory-only, scoped to the selected installation and repository, and never logged.
4. Implement an owner-scoped account store write path and revocation flow before enabling account connection/disconnection UI.
5. Before each task, the user must manually select one connected account and one repository. Re-check repository access and permissions immediately before queueing and again before Git operations.
6. Bind the task approval to authenticated user, selected account ID, repository ID/full name, plan digest, and expiry. Any change invalidates approval.

## Explicit restrictions
- No automatic GitHub account or repository switching.
- No organization-wide access expansion; honor the installation's selected repository scope.
- Never store personal access tokens or GitHub OAuth tokens in browser storage, SQL plaintext, logs, or task records.
- GitHub branch/commit/PR automation is not activated in this phase. Merge and deployment remain separate human-only actions.
- No live GitHub App, real account credentials, API calls, billing, merge, or deployment were used in tests.
