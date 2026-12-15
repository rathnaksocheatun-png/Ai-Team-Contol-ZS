# Phase 192 — GitHub Write Approval Gate

Status: implemented as a fail-closed authorization preflight module. It does not enable repository writes.

## What changed

- Added `github-write-approval-gate.mjs`.
- Added focused Node test coverage in `github-write-approval-gate.test.mjs`.
- Requires a separately approved grant with an explicit, one-time approval ID.
- Binds approval to the authenticated owner, manually selected GitHub account, repository ID, base ref, immutable base commit SHA, plan digest, and exact change-manifest digest.
- Enforces an expiry and an exact minimal scope set: `contents:write` and `pull_requests:write`.
- Rejects workflow and Git metadata paths, traversal, malformed paths, and oversized change manifests.
- Delegates one-time consumption to an atomic store contract. The module fails closed if no such store is provided or consumption is refused.

## Important distinction from existing execution confirmation

The existing atomic execution admission (migration 033) intentionally records acknowledgement that provider calls and GitHub writes are *not* enabled. It queues an execution run but does not authorize GitHub writes.

This phase therefore introduces a separate GitHub-specific approval gate rather than treating task-plan approval or execution-queue admission as permission to modify a repository.

## Current integration boundary

- The new gate is not wired into a live GitHub write adapter.
- No production atomic approval-store implementation or schema is added in this phase.
- No GitHub App token is requested or used.
- `githubWritesEnabled` and `providerCallsEnabled` remain hard-coded false in the result.
- A successful result means only that a grant passed the preflight checks and its one-time store contract accepted consumption; it does not mean a repository write occurred.

## Required before live use

1. Implement a durable atomic store for GitHub-specific approvals with owner scoping, expiry, revocation, and unique one-time consumption.
2. Integrate the gate with the manually selected GitHub installation and repository identity resolver.
3. Revalidate the base ref and commit SHA immediately before any write.
4. Verify the approved manifest against the exact proposed patch and expected blob SHAs.
5. Add transactional cancellation/revocation race tests and idempotent GitHub operation reconciliation.
6. Independently review installation permissions, path policy, audit retention, and token isolation.
7. Resolve the existing Dependency Review HTTP 403 and pass exact-head CI.

## No-activation invariants

- No provider calls or paid usage.
- No GitHub repository writes from this phase.
- No workflow permission expansion.
- No persistent database migration.
- Worker and scheduler remain disabled.
- Merge and deployment remain human-only.
