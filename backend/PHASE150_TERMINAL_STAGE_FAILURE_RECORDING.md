# Phase 150 — Terminal Non-failover Stage Failure Recording

Status: implemented in the durable stage store; exact-head CI validation pending.

## Objective

Ensure ordinary provider errors, invalid output, and other non-failover terminal outcomes are recorded against the exact durable stage attempt instead of leaving the attempt running until lease expiry.

## Implementation

- Added `PostgresExecutionStageStore.failStageAttempt()`.
- Accepts only `provider_error` and `worker_lease_expired`; rate-limit/quota categories are rejected because those require the separate trusted failover-evidence/outbox path.
- Uses the shared transaction lock order: execution run → logical stage → durable attempt → provider assignment.
- Rechecks owner, active/unexpired run, stage status, worker ID, fencing token, attempt ID, attempt lease, source profile, and current assignment/billing mode.
- Atomically marks the exact attempt failed and the logical stage failed; clears worker/lease fields and records a safe failure category.
- Does not create a checkpoint, outbox event, provider switch, or retry permission. The run must stop for these failures.

## Tests

- Added a store unit test for the successful atomic terminal transition and transaction commit.
- Added a test proving failover categories cannot enter this method and do not touch the database.
- Exact-head backend unit, PostgreSQL integration, and CodeQL checks are required before validation.

## Safety

The method is not a provider executor and does not perform network calls. Worker/scheduler remain disabled; no persistent migrations, paid provider usage, GitHub write execution, merge, or deployment.
