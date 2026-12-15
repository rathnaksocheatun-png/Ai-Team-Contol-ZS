# Phase 166 — Final Release Gate Register and Dependency Review 403 Investigation

Status: engineering documentation checkpoint only. This phase does not approve a release or enable execution.

## Exact-head CI review

The latest reviewed pull-request head recorded before this checkpoint was `fccd59b14919642a6172c274d9f3ab0ccf521b9c`.

- Backend Tests: passed.
- CodeQL Security Analysis: passed.
- Dependency Review: failed because GitHub returned HTTP 403 for the dependency-review endpoint:
  `GET /repos/{owner}/{repo}/dependency-graph/compare/{base}...{head}`.
- The workflow log confirms the action received only the declared read permissions (`contents: read`, `pull-requests: read`). The action itself is pinned to a full commit SHA.
- This is an API/repository authorization or dependency-graph availability issue, not evidence that the dependency diff is clean.
- Do not disable the check, mark it optional, skip it, or broaden token permissions speculatively. A repository owner must inspect the repository's dependency-graph/security settings and the GitHub App/token authorization for this endpoint, then rerun the check. Preserve the failure until a successful dependency review is recorded.

## Production no-go gates

The following are separate, required gates. Passing unit tests, PostgreSQL integration, or CodeQL does not satisfy them.

1. **Repository confidentiality:** the repository is public. The owner must decide whether it should become private before private source material, user data, or production secrets are introduced. No visibility change is made by this phase.
2. **Private execution artifacts:** configure and independently verify a production private object-storage driver, managed envelope-key service, and durable orphan-cleanup queue. Test owner isolation, encryption, integrity, deletion, and failure recovery.
3. **Approved source context:** implement and review a repository-source reader and prompt builder with explicit user approval, bounded file selection, secret exclusion, and data-minimization controls. Do not send repository contents to multiple providers without explicit approval.
4. **Provider recovery:** configure and review a trusted same-billing-mode backup policy and preferred-provider health probe. No provider credentials or live provider requests are configured by this phase.
5. **Execution authorization:** replace the confirmation-only boundary with a separately reviewed durable authorization/enqueue protocol. The current confirmation API records consent only; it does not enqueue a run. Keep the queue confirmation verifier fail-closed until that protocol is implemented and tested.
6. **GitHub write workflow:** implement separate approval-bound branch creation, narrowly scoped edits, test execution, and PR creation. GitHub merge and production deployment remain human-only.
7. **Payments and paid features:** select and configure a payment provider, verify signed webhook delivery, and complete refund/chargeback and entitlement integration before accepting payments. No payment provider is configured and no payment is accepted.
8. **Design Slide:** complete private upload, processing, content-preservation validation, and export acceptance tests before enabling document-to-slide processing.
9. **Independent review:** obtain independent security review of authentication, owner isolation, storage, provider data flow, billing, worker supervision, and GitHub permissions.

## Hard safety invariants

- Worker and scheduler remain disabled.
- No live AI provider calls, paid usage, GitHub writes, persistent database migrations, merge, or deployment are performed.
- No secrets are added to source control, PR descriptions, or logs.
- No security check is bypassed to obtain a green status.
- The PR remains Draft and unmerged until all required review and release approvals are complete.

## Exit criteria

This register is complete as documentation when every gate above has an owner, evidence, and an independently verified pass. Until then, the project remains an engineering preview, not production-ready.
