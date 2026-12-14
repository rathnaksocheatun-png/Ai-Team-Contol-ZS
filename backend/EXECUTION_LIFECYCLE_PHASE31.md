# Phase 31 — Bounded Execution Lifecycle and Change-Set Safety

## Implemented
- Explicit run-state transition model with terminal-state enforcement.
- Owner-scoped PostgreSQL state transition primitive using a transaction and audit event.
- Server-side lifecycle duration cap of 10 minutes; retries remain disabled (maximum one attempt).
- Migration 008 adds run-state values, lifecycle timestamps, lease metadata, and owner-linked audit history.
- Change-set preview validator allows only small text additions/modifications to an allowlisted set of source/documentation files.
- Rejects path traversal, absolute/hidden/metadata paths, secrets, workflow paths, binary/control content, symlinks, deletes, duplicate paths, oversized files, and suspicious credential patterns.
- Every validated change set is marked review_only; no file writes are performed.

## Deliberate activation boundary
- No queue worker is started or wired to live provider adapters.
- No provider API calls, charges, shell execution, test execution, GitHub reads/writes, branch creation, or Pull Request creation.
- No automatic retries, merge, or deployment.
- Migration 008 is committed only; it is not applied to a live database.
- A later phase must add separately approved queue activation and a sandbox with strict resource limits before any execution.

## Limits
- 20 files maximum; 32 KiB per file; 128 KiB total.
- 10-minute maximum run window; one attempt; retry disabled.
