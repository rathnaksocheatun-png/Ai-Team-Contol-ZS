# Phase 231 — Production Readiness Final Gate

## Executive status

**Not production-ready for activation.** The authorization boundaries added in Phases 228–230 are isolated preflight modules. They are deliberately not connected to the production HTTP runtime, PostgreSQL lifecycle stores, or live GitHub/merge/deployment adapters.

This phase records the verified state and the exact human-controlled handoff. It does not enable any capability.

## Verified implementation

- Phases 219–220 provide durable one-time GitHub approval confirmation primitives and authenticated route adapters.
- Phase 221 explicitly keeps the production approval routes unavailable (HTTP 503) and GitHub writes disabled.
- Phases 222–227 add separate preflight boundaries for manifest, branch, file, and commit authorization; the write/commit executors remain hard-disabled.
- Phase 228 adds separate draft-PR approval and preview-only executor.
- Phase 229 adds separate merge approval and preview-only executor.
- Phase 230 adds separate environment-scoped deployment approval and preview-only executor.
- Production runtime still reports `githubWriteApprovalApiEnabled: false` and `githubWritesEnabled: false`; the approval confirmation routes fail closed with 503.
- Production runtime starts the execution worker with `enabled: false`. Provider execution adapters are absent unless explicit private execution configuration is supplied.

## Required work before any production activation

1. **Human authorization and ownership:** confirm the production owner, selected GitHub App installation/account, target repository, production environment owner, and who may approve each action.
2. **Database readiness:** inspect migrations 034/035 and all approval-related schema on the target environment; verify backups, restore test, migration ordering, least-privilege DB role, and rollback plan. Never run production migrations from this phase.
3. **Approval persistence:** design and migrate distinct durable records for PR, merge, and deployment approvals, with owner/account/repository/task binding, immutable digests, expiry, revocation, audit history, and atomic one-time consumption.
4. **Trusted evidence:** ensure PR head/base, merge commit, required checks, reviews, artifact provenance, workflow conclusion, environment protection and deployment configuration are fetched and verified server-side. Browser-provided booleans are never evidence.
5. **Runtime composition:** wire authenticated session identity, CSRF, origin/TLS checks, rate limiting, selected-account revalidation and approval stores into production routes. Keep all feature flags false until independent review.
6. **UI integration:** integrate the review screens into the actual authenticated app, show exact repository/account/refs/digests/scopes/expiry, and test mobile, keyboard, cancellation, re-authentication and expiry.
7. **Operation-level revalidation:** immediately before every future write, commit, PR creation, merge or deploy, re-fetch immutable state and revalidate the exact approval. Earlier preflight receipts cannot authorize later operations.
8. **Independent security review:** review threat model, secrets, logs, replay/race behavior, permissions, branch protections, environment protections and incident rollback.
9. **Separate explicit approvals:** obtain human approval for enabling GitHub writes, then separate approval for merge and deployment. Never infer one from another.

## Current hard stops

- No production DB migrations were applied.
- No approval endpoint was enabled.
- No GitHub branch/file/commit write was executed by these preflight executors.
- No pull request was opened by the Phase 228 executor.
- No merge was performed by the Phase 229 executor.
- No deployment was performed by the Phase 230 executor.
- No provider calls or background workers were activated by these phases.
- No PR was merged or deployed by this work.

## Final handoff

This is the final safe pre-activation gate. The next action is not another autonomous code phase: it requires the repository owner to review the stacked draft PRs and explicitly authorize the production integration plan, target environment, and eventual enablement. The assistant must stop before merging, applying production migrations, enabling writes, merging PRs, or deploying.
