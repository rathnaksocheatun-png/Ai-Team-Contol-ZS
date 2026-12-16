# Phase 229 — Secure Merge Authorization Boundary

- Requires a distinct one-time human `merge_pull_request` approval. Earlier branch, file, commit, and PR approvals do not authorize merge.
- Binds owner, manually selected account, immutable repository ID, task, PR number, exact head/base/merge SHAs, title/body/plan/manifest digests, and expected base branch.
- Requires open non-draft PR, trusted mergeability, required-check success, required review approval, and exact `pull_requests:write` scope.
- Atomic consume-once; expiry, revocation, replay and any identity/ref/SHA/digest drift fail closed.
- Preview only. No live merge adapter; constructor rejects enabled mode and `execute()` always returns 503.
- GitHub writes, provider calls, workers and deployment remain disabled. Merge approval does not authorize deployment.
- The required-check and review booleans must be produced by trusted server-side GitHub evidence, never browser input.
