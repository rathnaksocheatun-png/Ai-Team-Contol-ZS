# Phase 223 — GitHub Write Executor Safety Layer

## Scope

This phase adds a dry-run-only execution boundary. It is not a GitHub write implementation and it does not activate any write capability.

## Preview boundary

- Requires the Phase 222 approval gate to return an explicit preflight-only result.
- Displays only the exact approved file paths and operations.
- Requires a one-to-one match between approved paths and UTF-8 file payloads; rejects missing, extra, duplicate, or malformed payloads.
- Enforces a maximum of 20 files, 256 KiB per file, and 1 MiB total payload.
- Produces a structured preview with immutable repository/base/plan/manifest identifiers and explicit disabled flags.

## Hard-off execution boundary

- Construction rejects `enabled: true`.
- Construction rejects an attached GitHub write adapter.
- `execute()` always returns HTTP-style 503 `github_write_executor_disabled`.
- Preview never creates a branch, commits files, opens a pull request, calls an AI provider, or starts a worker.
- Merge and deployment remain separately disabled and human-controlled.

## Approval lifecycle note

The Phase 222 approval gate atomically consumes its one-time approval for the security preflight. This phase therefore treats preview as a one-time review record, not as permission for a later write. A future write-enabled phase must introduce a separately reviewed authorization lifecycle that revalidates approval immediately before each operation, with no implicit reuse of this preflight receipt.

## CI

Node unit tests cover exact payload matching, extra/missing/duplicate paths, payload size limits, disabled execution, adapter non-invocation, and fail-closed behavior.
