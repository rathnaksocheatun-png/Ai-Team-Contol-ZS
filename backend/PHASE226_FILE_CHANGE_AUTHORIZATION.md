# Phase 226 — Secure File Change Authorization Boundary

## Scope

Adds a separate file-change approval contract that binds the exact approved file operations and content hashes. The executor remains hard-disabled and performs preview only.

## Approval binding

- Requires an approved `write_files` action distinct from branch-creation approval.
- Binds owner, manually selected GitHub account, immutable repository ID/full name, task ID, base ref and immutable base commit SHA, plan digest, canonical manifest digest, expiry, and exact `contents:write` scope.
- Requires exact create/update operation manifest and exact UTF-8 file payload hashes.
- Consumes approval via an atomic one-time store; replay, expiry, revocation, mismatch, or altered payload fails closed.
- No delete, rename, symlink, submodule, binary/NUL payload, protected metadata path, traversal, duplicate/case-conflicting path, or oversized payload is accepted.

## Hard-off executor

- Preview only; no GitHub API or file-write adapter is accepted.
- Construction rejects `enabled: true` and any live file adapter.
- `execute()` always returns 503 `github_file_writes_disabled`.
- File authorization does not authorize branch creation, pull requests, merge, or deployment. Provider and worker paths remain disabled.

## CI coverage

Tests cover exact content/path/operation binding, account/repository/base/task/plan binding, expiry, one-time use, scopes, path attacks, binary content, symlink/submodule rejection, size limits, and disabled execution.
