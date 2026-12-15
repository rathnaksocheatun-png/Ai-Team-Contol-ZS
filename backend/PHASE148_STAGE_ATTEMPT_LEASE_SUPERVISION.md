# Phase 148 — Durable Stage-attempt Lease Supervision

Status: implemented as an isolated runtime primitive; not connected to production execution and not activated.

## Objective

Keep a claimed durable stage attempt alive while its bounded handler is running. Queue-run heartbeats alone are insufficient because the durable stage attempt and logical stage have their own leases.

## Implementation

- Added `createStageAttemptLeaseSupervisor()` in `stage-attempt-lease-supervisor.mjs`.
- The supervisor renews only the exact claimed attempt using `renewStageAttemptLease()` and its run, owner, stage, attempt, worker, and fencing-token identity.
- Defaults follow the existing supervision contract: 30-second heartbeat cadence and a lease no longer than 120 seconds.
- Heartbeat calls are single-flight; a lost lease, null renewal, or storage error aborts the handler with a sanitized failure code.
- Parent cancellation is propagated to the handler.
- The supervisor races handler completion against heartbeat failure, checks health before returning a result, stops its timer, and waits for any in-flight renewal before returning.
- The handler receives an AbortSignal and must honor it before producing any further side effects. The supervisor does not itself make provider or GitHub calls.

## Tests

- Successful repeated heartbeat uses the exact attempt fencing identity.
- Lost lease aborts the active handler and rejects the stage.
- Storage/heartbeat errors fail closed without exposing provider response text.
- Parent cancellation propagates.
- Lease bounds and required attempt identity are validated.

Tests are discovered by the existing backend `node --test` script. CI must confirm the exact commit before this phase is considered validated.

## Integration boundary

This primitive is deliberately not wired into the execution worker yet. The worker still cannot be considered safe for activation until the whole-run orchestrator:
1. Loads the approved task, plan digest, stage plan, provider assignments, profiles, billing mode, and safe checkpoint from trusted owner-scoped storage.
2. Executes every required stage in order and claims/completes only durable stage attempts.
3. Binds genuine provider quota/rate-limit evidence to the exact attempt and checkpoint.
4. Processes the durable failover outbox before claiming a retry, preserving Free/Paid mode and separate retry budgets.
5. Makes cancellation, run expiry, worker heartbeat loss, and stale-worker fencing terminal for the active execution.
6. Marks the queue run successful only after every stage and final output have been durably validated.
7. Proves crash/restart, duplicate delivery, heartbeat/completion/cancellation, failover/outbox, and PostgreSQL concurrency behavior.

## Safety

- Execution worker and scheduler remain disabled.
- No provider API requests or paid usage.
- No persistent database migrations.
- No GitHub branch writes, merge, or deployment.
- No payment or private-storage adapters configured.
- PR #38 remains Draft and unmerged.
