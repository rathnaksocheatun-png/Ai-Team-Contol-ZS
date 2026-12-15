# Phase 153 — Whole-run Worker Adapter Binding

Status: optional orchestration adapter wired into production runtime; worker remains hard-disabled.

## Implementation

- Added `createWholeRunWorkerHandler()` to adapt the bounded whole-run orchestrator to the worker handler contract.
- The adapter accepts only an explicit `status: "success"` result with a positive completed-stage count and an exact matching list of completed stage IDs. Partial, empty, malformed, or review-only results throw.
- Production runtime accepts an optional trusted `wholeRunOrchestrator` dependency and uses the validated adapter when supplied.
- Without that dependency, the existing `execution_handler_not_configured` fail-closed handler remains.
- Production runtime continues to construct `createExecutionWorkerRuntime({ enabled: false })` unconditionally. Supplying the adapter does not activate the worker or scheduler.
- The Phase 149 PostgreSQL completion barrier remains an independent database-level fence.

## Tests

- Added worker-adapter tests for valid whole-run success, partial/malformed completion claims, and missing orchestrator.
- Backend unit, PostgreSQL integration, and CodeQL checks must pass on the exact final commit.

## Safety

No environment flag or public API can enable this worker through this change. No provider calls, paid usage, persistent migrations, GitHub writes, merge, or deployment occurred.
