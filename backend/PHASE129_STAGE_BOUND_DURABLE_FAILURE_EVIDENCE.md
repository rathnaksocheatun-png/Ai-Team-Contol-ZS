# Phase 129 — Stage-Bound Durable Provider Failure Evidence

## Implemented
- `PostgresExecutionStageStore.completeStage` now rejects every failover intent that does not carry the module-private trusted evidence capability created by the provider adapter/gateway.
- Evidence must match the authenticated owner, exact stage role, exact provider profile, provider family, explicit billing mode, and failover reason.
- Source profile ownership/provider/billing mode is checked inside the same PostgreSQL transaction as stage completion and outbox insertion.
- The stage completion and evidence-bearing outbox row are committed atomically; any mismatch or insert failure rolls back the stage completion.
- Migration 023 adds evidence ID, provider family, source profile, billing mode, category, HTTP status, and observation timestamp to the outbox, with profile-owner FK and consistency checks.
- Outbox processing now checks the persisted evidence against the completed stage's provider profile, current active assignment profile/provider, billing mode, category, and HTTP status before switching.
- Legacy outbox rows may retain all evidence columns as NULL to permit a schema upgrade, but the consumer fails closed and will not process such legacy rows. They require explicit manual review/cancellation; no evidence is fabricated.
- Migration catalog review and tests now include migration 023.

## Tests added or updated
- Genuine adapter-issued rate-limit evidence is required for stage-bound outbox creation.
- Forged/caller-created evidence is rejected before opening a database transaction.
- Stage role/profile mismatch is rejected.
- Source profile provider or billing-mode mismatch rolls back the transaction.
- Outbox consumer verifies persisted evidence against the durable completed stage and active assignment.
- Existing owner scope, checkpoint, version, cancellation, and idempotency tests remain in place.

## Important limitations
- This binds evidence to the durable stage and provider assignment, but the task execution run schema does not yet persist and verify the approved task plan digest at the failover boundary. A separate orchestrator/run contract is still required before treating this as complete approved-plan binding.
- The evidence capability itself is process-local until the transaction persists its sanitized fields; a process restart before stage completion discards the capability and safely prevents failover.
- Migration 023 has not been applied to any database. Real PostgreSQL migration/concurrency rehearsal remains outstanding under Phase 127.
- No automatic failover worker, provider calls, paid usage, migrations on persistent databases, merge, or deployment was activated.

## Exit state
Phase 129 code and unit tests are prepared for CI. Do not enable failover or worker execution until exact-head Backend Tests and CodeQL pass, Dependency Review Forbidden is resolved, migration 023 and migrations 020–022 pass a disposable PostgreSQL rehearsal, and approved-plan digest binding is implemented.

PR #38 remains Draft and unmerged; base branch is unchanged.