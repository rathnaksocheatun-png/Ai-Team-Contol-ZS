# Phase 227 — Secure Commit Authorization Boundary

## Purpose

Introduce a separate human-approved commit preflight boundary. A branch approval or file-write approval cannot authorize commit creation.

## Exact approval binding

- Requires a distinct approved `create_commit` action.
- Binds owner, manually selected GitHub account, immutable repository ID/full name, task ID, exact branch ref, immutable base commit SHA and parent SHA.
- Binds plan digest, file manifest digest, canonical tree digest, exact create/update operations, regular blob modes, per-file content SHA-256 values, and exact commit-message digest.
- Requires a single exact `contents:write` scope and expiry.
- Uses an atomic one-time store; replay, revocation, expiry, or any identity/content/context mismatch fails closed.
- Rejects deletes, protected metadata paths, traversal, ambiguous refs, duplicate paths, symlinks/submodules/tree entries, and unsupported file modes.

## Hard-off execution

- Preview only. No Git object or commit is created.
- Constructor rejects `enabled: true` and any attached live commit adapter.
- `execute()` always returns 503 `github_commit_creation_disabled`.
- Commit approval cannot authorize branch creation, file writes, pull requests, merge, or deployment.
- Provider calls and workers remain disabled.

## Tests

Covers exact tree/content/message binding, parent/base equality, identity binding, one-time consumption, expiry/revocation, exact scopes, unsafe paths/refs/modes, and disabled execution.
