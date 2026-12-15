# Phase 152 — Trusted Provider Failure Binding Context Loader

Status: implemented as an owner-scoped read-only persistence query; exact-head CI validation pending.

## Objective

Give the trusted stage executor the exact durable facts needed to create a provider failover binding without trusting task text, model output, or caller-supplied context.

## Implementation

- Added `PostgresExecutionStageStore.getProviderFailureBindingContext()`.
- Requires the exact execution run, owner, stage, attempt, worker ID, and fencing token.
- Reads only an active, unexpired run and the matching non-invalidated, unexpired approval for the exact task, GitHub account, repository, and approved plan digest.
- Rechecks the running logical stage, active durable attempt, worker/fencing identity, ready owner-scoped source profile, and current provider assignment/billing mode.
- Retrieves only the nearest prior completed checkpoint for the same role and source provider. If no prior safe checkpoint exists, the returned context has `checkpoint: null`; the failover write path will still reject an unsafe switch.
- Returns a frozen, minimal context with no credentials or secret references. The final `failStageWithProviderEvidence()` transaction independently revalidates all fields under lock.

## Tests

- Added tests for exact owner/run/task/approval/attempt/assignment/checkpoint binding and fail-closed behavior when no active matching attempt exists.

## Safety

This is a read-only context loader. It does not select a backup provider, call a provider, create a failover event, or modify the assignment. Worker/scheduler remain disabled; no persistent migration, paid usage, merge, or deployment.
