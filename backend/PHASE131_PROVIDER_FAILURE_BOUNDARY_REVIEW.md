# Phase 131 — Provider Failure Boundary and Orchestrator Integration Review

## Result: design correction required before connecting the orchestrator

The disposable PostgreSQL 16 CI suite now passes migration application, schema constraints, concurrent delivery through the actual `PostgresProviderFailoverStore`, and the actual `PostgresExecutionStageStore` cancellation race.

A source review found an important semantic issue that must be corrected before connecting failover to `AIProviderGateway` or `AITeamOrchestrator`.

## Finding: provider failure must not be recorded as successful stage completion

Current `PostgresExecutionStageStore.completeStage({ ..., failoverIntent })`:
1. Requires adapter-issued trusted provider failure evidence.
2. Marks the running stage `completed`, stores a result reference and output digest, and mints a checkpoint.
3. Inserts the failover outbox event in the same transaction.

A provider rate-limit/quota response is a failed provider attempt, not a successful completed stage result. Treating it as a completed stage can misrepresent execution history and allow a checkpoint to imply successful output where none exists.

The existing implementation does roll back stage completion and outbox insertion together on validation/insert errors, but its successful failover-intent path has the semantic problem above.

## Required correction

Introduce a distinct provider-failure transition, separate from `completeStage`:
- The worker/orchestrator supplies the currently claimed stage identity and lease token, plus the module-private trusted evidence capability from the gateway error.
- The store locks the execution run first, verifies it is running, then locks the claimed stage and verifies owner, worker, lease token, unexpired lease, role and provider profile.
- It marks the attempted stage `failed` (never `completed`) and clears its lease.
- It finds a prior, durable, completed checkpoint for the same run, owner, role and source provider profile. A failure must not mint a new checkpoint.
- It verifies the active task approval, exact task/run/approval plan digest, GitHub account and repository binding.
- It inserts an outbox event referencing that prior safe checkpoint and separately records the failed stage identity.
- All failure-stage transition and outbox insertion writes are atomic. Any mismatch rolls back both.
- The outbox consumer validates the evidence against the failed stage and validates the checkpoint against the separate completed stage.
- If no valid prior checkpoint exists, do not fail over. Mark the failed stage and require explicit safe restart/replanning or human review.
- A subsequent retry on the substitute provider must use a new attempt/stage identity or an explicit bounded retry model; never reuse a stale lease or silently mark the failed attempt complete.

## Migration implications

A follow-up migration is likely required to add a distinct failed-stage reference to the outbox and the necessary owner-scoped foreign key / uniqueness constraints. Do not alter already-applied production databases. Migration proposals must be rehearsed only in the disposable PostgreSQL CI service.

## Tests required before orchestrator integration

1. Real provider adapter 429/quota evidence transitions a claimed stage to failed and creates one outbox event only when a valid prior checkpoint and current approval exist.
2. The failed stage never receives a checkpoint or result digest.
3. Forged evidence, wrong owner, wrong role/profile/provider/billing mode, stale lease, stale assignment version, expired/revoked approval, changed plan digest, and missing prior checkpoint all fail closed.
4. Transaction rollback leaves neither a failed-stage transition nor an outbox event partially committed.
5. Outbox consumer validates the failed stage and the prior completed checkpoint independently.
6. Concurrent cancellation wins or serializes safely; a cancelling/cancelled run cannot enqueue or process failover.
7. Duplicate outbox delivery creates exactly one assignment transition and one audit event.
8. Actual Node.js stores run these tests on independent PostgreSQL connections.

## Safety and execution boundary

- No AI provider API calls or paid usage.
- No production database or Railway access.
- No worker/scheduler activation.
- No GitHub branch writes beyond this Draft PR's code/documentation changes.
- No PR merge or deployment.
- PR #38 stays Draft and unmerged.

## Exit

Phase 131 is a review/design correction, not a completed failover integration. Do not connect automatic failover to the AI team orchestrator until the corrected failure transition, migration, actual PostgreSQL tests, and security gates pass.
