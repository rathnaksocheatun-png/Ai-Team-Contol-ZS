# Phase 198 — Approval Audit Policy Review

Status: review completed; no schema or runtime behavior changed.

## Scope

Review the Phase 193 approval tables and the Phase 197 lifecycle transitions before any production write path is considered. This phase is intentionally review-only: it does not select a legal or operational retention period and does not alter database behavior.

## Verified schema observations

- `github_write_approval_events` records `created`, `consumed`, `revoked`, and `expired` event types with a database-generated identity, owner ID, approval ID, bounded JSON metadata, and timestamp.
- The event table has owner/time indexing, but no explicit retention or archival policy is encoded in the schema.
- Both approval and event rows are configured with cascading deletion from their owning user; event rows also cascade when the referenced approval row is deleted. Therefore, this event table is an operational lifecycle log, not an immutable compliance ledger.
- The approval status constraint limits status values and requires timestamps for consumed/revoked states, but does not enforce every possible cross-field lifecycle invariant (for example, excluding stale lifecycle timestamps on other states).
- Current store behavior writes lifecycle events in the same transaction as create, consume, expiry, and revoke transitions. Phase 197 adds an explicit expiry event and verifies key races against a disposable PostgreSQL database.

## Decisions intentionally not made

- No retention duration, legal hold, archival destination, or deletion exception is selected. These require an explicit product, privacy, and operational owner decision.
- No promise of tamper-proof or immutable audit storage is made.
- No change is made to cascading deletion, because changing account/user deletion semantics without an approved data-retention requirement could retain personal data unexpectedly.
- No new migration is introduced in this review-only phase.

## Requirements before production consideration

1. Obtain an owner-approved retention and deletion policy that covers both approval records and event records, including user deletion and any legal-hold requirements.
2. Decide whether audit evidence must survive approval deletion. If so, design a privacy-reviewed archival/separation model rather than silently removing cascading deletes.
3. Define lifecycle consistency invariants and test them against all transitions, including revoke-after-consume and expiry/revoke races.
4. Define safe metadata allowlists and size limits at the store boundary; never record credentials, tokens, raw source content, or unbounded provider responses.
5. Add disposable-PostgreSQL tests for any future schema constraints or retention job. Any cleanup job must be disabled by default until separately authorized.
6. Require independent human review and a separate rollout approval before any persistent migration, worker, scheduler, or production write adapter is enabled.

## Validation and safety boundary

- This phase changes documentation only; no SQL migration or runtime code is changed.
- No persistent database is accessed or migrated.
- No GitHub write adapter, provider call, paid usage, worker, or scheduler is enabled.
- No workflow permissions are broadened.
- No PR is merged and no deployment is performed.
