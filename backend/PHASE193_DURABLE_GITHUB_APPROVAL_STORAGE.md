# Phase 193 — Durable GitHub Approval Storage

Status: transactional PostgreSQL storage contract and migration added. Not connected to a live GitHub write adapter.

## Implemented

- Migration 034 creates owner-bound GitHub write approval records and an associated audit-event table.
- Approval records bind the owner, manually selected GitHub account, repository ID, base ref and immutable commit SHA, plan digest, exact manifest digest, minimal scope set, expiry, and lifecycle timestamps.
- The PostgreSQL store verifies that the selected GitHub account belongs to the owner and is not revoked when an approval is created and again when the approval is consumed.
- Consumption locks the approval row and atomically transitions only an unexpired, matching `approved` record to `consumed`; replay and mismatches fail closed.
- Revocation is owner-scoped, transactional, audited, and can revoke a previously consumed grant so a future write adapter can re-check revocation immediately before each operation.
- Audit events contain bounded identifiers/digests and scope metadata, not credentials or raw source content.
- Unit tests cover account ownership/revocation, exact binding, replay, expiry, lifecycle transitions, and scope validation.

## Integration boundary

- The store implements the atomic `consumeOnce` contract used by the Phase 192 approval gate, but is not yet wired into a production approval API or GitHub write adapter.
- The calling layer must load approval records by authenticated owner, construct the gate request from server-verified selected-account/repository context, and re-check status/revocation immediately before each GitHub operation.
- The migration is CI/disposable-database scope only. It has not been applied to any persistent database.
- No production DB credentials, GitHub installation tokens, provider credentials, or secrets are introduced.

## Safety invariants

- No GitHub write or provider call is enabled by this storage layer.
- No workflow permission changes, worker/scheduler activation, merge, or deployment.
- Human approval remains mandatory for merge and deployment.
- Migration 034 requires independent schema review, backup/restore planning, and separate owner authorization before any persistent rollout.
- Dependency Review HTTP 403 remains a blocking release gate.

## Next

Phase 194 should add an owner-authenticated approval API and revocation/status endpoint, then test the complete lifecycle with disposable PostgreSQL concurrency and account-revocation races. The API must still return preflight-only authorization; no GitHub write adapter should be activated.
