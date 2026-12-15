# Phase 144 — Queue Worker Heartbeat Supervision and Lease Fencing

## Implemented
- Added a periodic automatic queue heartbeat supervisor to the bounded background worker.
- Production execution-worker defaults use a 30-second heartbeat cadence and a maximum 120-second worker timeout/lease window.
- If a queue heartbeat returns no live lease or the heartbeat operation fails, the worker aborts its signal and stops treating its handler result as successful.
- The worker checks its abort signal again immediately before finalizing the run.
- PostgreSQL `finish()` now requires the worker's queue lease to remain live, so an expired/stale worker cannot complete a run after losing its lease.
- Added tests for automatic heartbeat, heartbeat lease loss, and stale completion fencing.

## Boundaries
- Worker activation remains disabled and manual-only in production runtime.
- This phase supervises the queue/run lease only. The future whole-run handler must separately renew each durable stage-attempt lease with `renewStageAttemptLease()` every 30 seconds and stop on any failed renewal.
- No AI provider calls, paid usage, GitHub writes, worker activation, merge, or deployment occurred.
- Full backend and CodeQL CI must pass on the latest head before this phase is considered accepted. Dependency Review's separate GitHub API Forbidden issue remains unresolved and must not be bypassed.