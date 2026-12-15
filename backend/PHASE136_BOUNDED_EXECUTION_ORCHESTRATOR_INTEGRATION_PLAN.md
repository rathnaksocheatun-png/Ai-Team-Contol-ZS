# Phase 136 — Bounded Execution Orchestrator Integration Plan

Status: architecture review; no worker activation or provider execution.

## Current architecture findings

1. `AITeamOrchestrator` is intentionally report/review-only. It invokes four specialists, reconciles their reports, and explicitly returns `executionSideEffects:false`. It does not edit files, call GitHub, create branches, or run code.
2. `AIProviderGateway` can issue a provider call and attach module-private trusted failure evidence to a genuine adapter-origin error.
3. Durable stage primitives now exist:
   - `claimStageAttempt` creates an owner-scoped attempt with idempotency and a lease.
   - `completeStageAttempt` atomically completes the attempt and logical stage.
   - `failStageWithProviderEvidence` requires adapter evidence plus a trusted orchestrator binding and writes a failed attempt/outbox event.
   - `PostgresProviderFailoverStore.processOutboxEvent` applies the durable same-billing-mode failover.
   - `cancelIncompleteStages` terminally cancels active attempts and logical stages.
4. `ExecutionWorkerRuntime` is disabled by default and has a single concurrency slot. It must remain disabled until a complete end-to-end handler and all gates are reviewed.

## Critical lifecycle constraints before wiring

- The bounded worker currently treats any resolved handler as whole-run success. A stage-level handler must not be plugged into it directly: returning after a failover outbox is merely pending could incorrectly mark the whole run completed.
- Queue run attempts are bounded separately from stage provider attempts. The orchestrator must execute the full ordered stage plan within one claimed run, or a redesigned queue contract must explicitly support resumable stage-level scheduling.
- Queue heartbeat extends the run lease; it does not extend a durable stage-attempt lease. A dedicated transactional stage-attempt heartbeat is required before long-running provider calls.
- Worker timeout and gateway timeout must be coordinated. Provider calls are bounded, but a multi-role run may exceed one per-call timeout.
- Cancellation must be checked between stages and must serialize with stage completion, failure recording, failover outbox processing, and retry claim.
- Failover must process the durable outbox before claiming a retry; retries must preserve explicit billing mode and remain bounded.
- Backup selection must come from trusted server-side policy and ready owner-scoped profiles, never from task text or model output.
- The final coordinator may produce a review-ready result, but it cannot authorize GitHub writes, merge, or deployment.

## Proposed implementation sequence

1. Add `PostgresExecutionStageStore.getProviderFailureBindingContext` as an owner-scoped read-only query for the exact active run, approved task, stage, attempt, assignment, source profile, and prior safe checkpoint. The write transaction continues to revalidate every value.
2. Add `heartbeatStageAttempt` with run-first lock order, worker/lease fencing, PostgreSQL time, and lease expiry capped by the execution run expiry.
3. Implement a bounded whole-run execution orchestrator that:
   - consumes the approved plan and validated role assignments;
   - processes stages in sequence;
   - claims a durable attempt for each stage;
   - calls the gateway only with the selected owner-scoped profile and explicit billing mode;
   - completes a stage only on validated successful output;
   - on genuine rate-limit/quota evidence, creates the Phase 135 binding, writes the failed attempt/outbox, processes the outbox, and claims a new attempt;
   - stops on cancellation, timeout, non-failover errors, invalid output, missing safe checkpoint, exhausted attempt budget, or unavailable backup profile.
4. Integrate that handler with the bounded worker only after run-level completion semantics, heartbeats, retry/cancellation races, and idempotent resume behavior are proven with actual PostgreSQL.
5. Keep worker activation manual and disabled in deployment configuration until explicit human review.

## Acceptance tests

- Actual PostgreSQL multi-stage run completes only when every required stage is completed.
- Provider failure cannot mark the whole run complete or mint a success checkpoint.
- Outbox processing precedes retry claim.
- Heartbeat races safely with cancellation and stale-worker completion.
- Cancellation stops before any later stage or provider request.
- Run expiry and stage-attempt expiry fence old workers.
- Repeated outbox delivery and idempotent worker resume do not duplicate attempts, assignments, audit events, or GitHub writes.
- Free/paid mode is unchanged throughout every failover and recovery.
- No automatic merge, production deployment, or worker enablement.

## Explicitly not authorized

- No live provider API calls or paid usage.
- No Railway/persistent database migration.
- No worker activation or scheduler enablement.
- No GitHub merge or deployment.
- No secrets added to the repository or chat.
