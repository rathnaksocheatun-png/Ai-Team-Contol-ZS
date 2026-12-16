# Phase 225 — Secure Branch Creation Authorization Boundary

## Scope

This phase introduces a distinct, branch-specific approval contract and a hard-disabled executor boundary. It does not create Git branches.

## Separate branch approval

- Requires a separate approval with state `approved` and action `create_branch`.
- Binds owner, manually selected GitHub account, immutable repository ID and full name, task ID, exact derived branch name, base ref and immutable base commit SHA, plan digest, manifest digest, expiry, and the exact `contents:write` scope.
- Consumes the approval through an atomic one-time store. Replays, expired approvals, revoked approvals, mismatched context, and non-exact scopes fail closed.
- This branch approval is distinct from file-change approval. It does not authorize file writes, pull requests, merges, or deployments.

## Hard-off executor

- Preview requires the branch-specific authorization preflight and returns a dry-run record only.
- Construction rejects `enabled: true` and rejects any attached branch adapter.
- `execute()` always returns HTTP-style 503 `github_branch_creation_disabled`.
- No GitHub client, ref creation, provider, worker, file write, merge, or deployment path is present.

## Lifecycle note

The atomic approval is consumed for preflight review only. A future live branch-creation release requires a separately reviewed lifecycle that validates the exact approval immediately before a single operation, a production-backed atomic store, explicit human authorization, and independent security review. No preflight receipt may be reused as permission for later writes.

## CI

Unit tests cover one-time consumption, replay, expiry, owner/account/repository binding, exact branch and base binding, plan/manifest digests, scope restrictions, disabled execution, and adapter non-invocation.
