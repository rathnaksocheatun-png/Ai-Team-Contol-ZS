# Phase 294 — Verify canonical change plans against the immutable GitHub base

## Implemented

- Extend the canonical change manifest so every update binds the SHA-256 digest of the existing base file as well as the proposed content digest. Create operations explicitly bind no prior file digest.
- Add a read-only verifier that loads the task and persisted plan from owner-scoped server stores; browser review fields are not accepted as authority.
- Re-check the selected account is active and still belongs to the owner, and re-check the exact repository identity through the owner's GitHub installation.
- Require the selected base branch head to still equal the plan's immutable base commit SHA. A moved branch requires a fresh plan.
- At that commit, verify update targets are regular files with the exact stored base-content digest and create targets are absent.
- Return only the verified review binding and short expiry; source file bytes are never returned or persisted by the verifier.
- GitHub failures return generic errors and fail closed.

## Safety boundary

- Read-only GitHub API calls only. No source contents are sent to an AI provider.
- No branch creation, file writes, commits, pull requests, workers, merge, or deployment.
- The verifier is not wired into production runtime or the approval confirmation API. Phase 292 still requires an explicit trusted integration.
- Disposable test fixtures only; no production database changes.
