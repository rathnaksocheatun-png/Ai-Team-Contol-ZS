# Phase 228 — Secure Pull Request Authorization Boundary

## Purpose

Adds a separate, one-time human approval contract for a draft pull request. Branch, file, and commit approvals cannot authorize PR creation.

## Exact approval binding

- Requires a distinct approved `create_pull_request` action.
- Binds owner, manually selected GitHub account, immutable repository ID/full name, task ID, exact head/base branch refs and immutable SHAs.
- Binds plan digest, manifest digest, exact PR title digest, and exact PR body digest.
- Requires draft mode and disables maintainer modifications.
- Requires exactly `pull_requests:write`; no contents, merge, or deployment scope.
- Uses an atomic one-time store; expiry, revocation, replay, identity mismatch, changed refs/SHAs or changed PR metadata fail closed.

## Hard-off executor

- Preview only; no PR API or live adapter is accepted.
- Constructor rejects `enabled: true` and any attached PR adapter.
- `execute()` always returns 503 `github_pull_request_creation_disabled`.
- PR approval cannot authorize branch creation, file writes, commits, merge, or deployment.
- Provider calls and workers remain disabled.

## Tests

Covers exact metadata binding, identity and ref/SHA binding, one-time use, expiry/revocation, exact scope, draft-only behavior, disabled maintainer modifications, invalid refs and disabled execution.
