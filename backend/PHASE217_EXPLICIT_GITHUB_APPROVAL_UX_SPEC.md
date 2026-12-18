# Phase 217 — Explicit GitHub write approval UX specification

## Purpose

Define the human approval boundary required before the GitHub write-approval API can be safely wired into the production runtime. This phase is specification-only. It does not enable GitHub writes or activate the approval endpoints.

## Required review screen

Before a user can approve a proposed write operation, the UI must render a stable review of:

- The manually selected GitHub account and installation identity.
- Repository owner/name and immutable repository ID.
- Target base branch/ref and immutable base commit SHA.
- The exact proposed file paths and operation types (create, update, or delete).
- A human-readable change summary and immutable plan/manifest digests.
- The exact permitted write scopes, with each scope explained.
- Approval expiry, one-time-use behavior, and the task/run identifier.
- A clear statement that approval is not permission to merge or deploy.

The review must be generated from the server-validated plan. Client-provided display values must never be treated as authoritative.

## Explicit confirmation protocol

1. Planning and preflight may display a proposed plan but must not create an approval record.
2. The user must open the review screen and deliberately activate a clearly labelled approval control.
3. The confirmation request must reference a server-issued, short-lived challenge bound to the authenticated owner, selected account, repository ID, base ref/SHA, plan digest, manifest digest, scopes, and expiry.
4. The server must atomically validate and consume the challenge, re-check owner/account/repository binding, and reject altered, expired, replayed, or revoked requests.
5. The approval record may be created only after that explicit confirmation succeeds.
6. The UI must show the exact approved scope and expiry; it must not imply that a write, merge, or deployment has occurred.

No approval may be inferred from task creation, plan review, general execution confirmation, page load, checkbox defaults, or background requests.

## Required negative and positive tests

- No approval row is created during planning, preflight, page load, or a read-only review.
- No approval row is created when the confirmation control is not activated.
- Missing, invalid, expired, replayed, or owner-mismatched challenges are rejected.
- Changing account, repository ID, branch/ref, base SHA, plan digest, manifest digest, scopes, or expiry invalidates the challenge.
- Revoked or disconnected accounts cannot receive or consume approvals.
- A successful deliberate confirmation creates exactly one approval bound to the displayed immutable values.
- Repeated confirmation cannot create duplicate approvals or broaden scopes.
- The UI accurately distinguishes approval from execution, GitHub writes, merge, and deployment.

## Runtime activation gates

Do not wire `PostgresGithubWriteApprovalStore` or `createGithubApprovalManagementApi` into production until all of the following are independently reviewed:

1. The approval UX and confirmation protocol are implemented.
2. The tests above run against the real disposable PostgreSQL integration environment.
3. Migration rollout, backup/rollback, and production database ownership are documented and approved.
4. Runtime configuration, secure transport, origin, authentication, CSRF, and rate-limit dependencies are verified.
5. Approval state is revalidated immediately before every future GitHub write, including account revocation and immutable target/manifest binding.
6. A separate GitHub write adapter is reviewed with least-privilege permissions and audit logging.
7. Merge and deployment remain separate human-controlled actions and are never implied by this approval.

## Current status

- Specification only; no application code or runtime wiring changed.
- GitHub write execution remains disabled.
- Worker and scheduler remain disabled by default.
- No production migration, credentials, provider calls, merge, or deployment was performed.
- Keep this pull request Draft for human review.
