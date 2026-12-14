# Phase 4 — authentication and GitHub authorization design

This document defines the security boundary before any real sign-in or GitHub account connection is enabled. It is a design specification, not a working OAuth implementation.

## User and account model

- Require an authenticated application user before showing private task data.
- A user may connect more than one GitHub account.
- For every task run, the user explicitly selects one connected GitHub account and one repository.
- Store GitHub account identity separately from the app user's identity.
- Never silently fall back to another GitHub account or repository.
- Show the selected account and repository in the final approval summary before a task can start.

## Sign-in and session requirements

A production implementation must use a maintained OAuth/OIDC library and the provider's documented authorization-code flow with PKCE where supported.

- Validate authorization responses and exact redirect URI.
- Generate cryptographically random, single-use state; bind it to the initiating browser session and expire it quickly.
- Validate issuer, audience, signature, nonce (when applicable), and token expiry.
- Use server-side sessions with opaque, random session identifiers.
- Cookies must be Secure, HttpOnly, SameSite=Lax or stricter, Path=/, and have bounded lifetime.
- Rotate the session identifier after sign-in and privilege changes.
- Provide logout that invalidates the server-side session.
- Add CSRF protection to state-changing requests and strict origin checks.
- Never accept access tokens, refresh tokens, or private keys from browser form fields.

## GitHub account connection

Use a GitHub App installation flow or narrowly scoped OAuth authorization only after permissions are reviewed.

- Request only the minimum repository permissions needed for the approved task.
- Prefer installation/repository selection over broad account-wide access.
- Persist encrypted tokens only in a server-side secret store or encrypted credential vault.
- Never log tokens, authorization codes, client secrets, private keys, or full callback query strings.
- Re-check the selected account and repository access immediately before each run.
- Record a stable provider account ID, not just a mutable display name.
- Support disconnect/revocation and handle revoked or expired credentials safely.

## Task approval boundary

The approval record must bind together:
- authenticated app user ID;
- explicitly selected GitHub account ID;
- exact owner/repository name and repository ID;
- immutable task plan version or digest;
- approved scope and requested permissions;
- timestamp and expiry.

Any change to account, repository, plan, or permissions invalidates the approval and requires a new approval. Never merge or deploy automatically.

## Required protections before production

- HTTPS only; trusted proxy configuration.
- Secure session store, encryption at rest, and managed key rotation.
- Login and callback rate limits; abuse monitoring.
- CSRF and origin validation.
- Strict input validation and output encoding.
- Audit events that exclude secrets.
- Account disconnect and token revocation.
- Dependency review, automated security tests, and adult review before paid services or billing.

## Current implementation status

No login, OAuth callback, session, GitHub App installation, token storage, task approval endpoint, or account connection is implemented in Phase 4. No credentials are required for this design stage. Do not expose the Phase 3 backend publicly.
