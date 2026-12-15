# Phase 151 — Bounded Whole-run Stage Orchestrator

Status: implemented as an injectable orchestration controller; not wired into the production worker and not activated.

## Objective

Provide one bounded run-level controller that executes the durable stage plan in order and returns success only after every required stage is durably completed.

## Implementation

- Added `createBoundedWholeRunOrchestrator()`.
- Loads a trusted run context and verifies that its owner and execution-run ID match the queue claim.
- Requires 1–32 uniquely identified stages and processes them in sequence.
- Checks worker cancellation before every stage and attempt; recorded run cancellation causes incomplete stages to be cancelled and prevents later stages from starting.
- Claims each stage through `claimStageAttempt()` with a fresh idempotency key and wraps the attempt handler in the Stage Attempt Lease Supervisor.
- Completes an attempt only after the injected stage executor returns an explicit success result with a non-empty result reference and SHA-256 output digest.
- Records ordinary/invalid-output failures through `failStageAttempt()`; this path cannot accept rate-limit or quota categories.
- For trusted failover, the injected executor must first record the failure using `failStageWithProviderEvidence()` and return `{ status: "failover_pending", eventId }`. The orchestrator consumes the outbox event before retrying.
- Added `listPendingOutboxForRun()` so a restarted worker can consume pending failover events before any retry claim.
- Re-reads the durable stage ledger at the end and refuses to return success unless every required stage is completed.
- The separate Phase 149 database barrier independently enforces the same all-stages-completed condition when the queue store marks a run successful.

## Adapter contract and remaining integration

The injected `loadContext` and `executeAttempt` functions are trusted server-side adapters. They must:
- Load only owner-scoped approved task, immutable plan digest, selected GitHub repository, provider profiles, explicit billing mode, and stage-specific instructions.
- Use only owner-owned, enabled, verified provider profiles and the selected billing mode.
- Never derive provider selection, credentials, GitHub repository, or permissions from model output or task text.
- On quota/rate-limit only, create a trusted adapter evidence capability, bind it to the exact attempt/checkpoint/assignment, record the failure, and return the durable outbox event ID.
- Never return `failover_pending` before the failed attempt and outbox event have committed.
- Return success only after output validation; no GitHub writes, branch creation, PR creation, merge, or deployment are part of this orchestrator.

This module is an integration seam, not a production-ready provider executor. It is intentionally not connected to the worker runtime until trusted context loading, failure-binding construction, provider adapter wiring, crash/restart tests, and real PostgreSQL orchestration tests are complete.

## Tests

- Sequential stage completion and whole-run success.
- Pending outbox recovery before the first retry claim.
- Newly recorded failover outbox processing before retrying the same stage.
- Cancellation prevents later stages and cancels incomplete stages.
- Invalid output is recorded as terminal failure and cannot complete the run.

## Safety

Worker and scheduler remain disabled. No provider API calls, paid usage, persistent migrations, GitHub write execution, merge, or deployment occurred.
