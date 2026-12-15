# Phase 139 — Worker Supervision and Bounded Orchestrator Gate

Status: design and acceptance contract only. No worker activation, provider execution, persistent migration, merge, or deployment.

## Goal

Define the safe boundary between the durable stage-attempt ledger and a future whole-run worker. Phase 138 provides a PostgreSQL-backed stage heartbeat; this phase must not turn that primitive into an active worker until the complete orchestration lifecycle is implemented and tested.

## Worker supervision contract

- A worker instance receives a server-generated worker ID and a fresh fencing token for every claimed stage attempt.
- The worker must renew the durable attempt lease every 30 seconds while it owns active work. Each renewal uses the existing database-backed `renewStageAttemptLease()` method and a lease duration no greater than 120 seconds.
- A heartbeat failure, timeout, cancellation signal, lost database connection, or lease expiry immediately fences the worker: abort its in-flight provider request where supported, stop producing side effects, and do not attempt to renew or complete the attempt again.
- A worker must never revive an expired lease. Recovery is a new attempt created only through the existing durable reclaim path after PostgreSQL confirms expiry.
- A restarted process receives a new worker ID and cannot reuse the previous process's worker identity or lease token.
- All completion, failure, retry, cancellation, and heartbeat paths retain the common lock order: run → stage → attempt → provider assignment.
- Heartbeat cadence is a proposed policy, not a production scheduler. The worker remains disabled until end-to-end race tests pass.

## Bounded whole-run orchestration contract

- The server loads the approved task, immutable plan digest, selected GitHub account/repository, owner-scoped provider profiles, explicit Free/Paid mode, and finite ordered stage plan from trusted storage.
- The orchestrator executes stages sequentially in one claimed run. It must not return success merely because one stage handler returned.
- A stage may complete only after output validation and durable completion of its exact attempt.
- For a trusted rate-limit/quota failure only, the orchestrator records the failed attempt and its trusted binding, processes the durable outbox, then claims the next bounded attempt. The billing mode cannot change during substitution.
- Authentication, permission, billing, malformed response, timeout ambiguity, cancellation, invalid output, missing safe checkpoint, and exhausted retry budget stop the run; they do not trigger provider failover.
- Cancellation is checked before every stage and before every provider request. No later stage may begin after cancellation.
- The whole run is successful only when every required stage is durably completed and the final coordinator output passes validation.
- GitHub writes, branch creation, PR creation, merge, and deployment remain outside this phase. Any later GitHub write flow requires its own approval-bound implementation; merge and production deployment always require separate human approval.

## Required tests before implementation can be enabled

1. Heartbeat vs completion and heartbeat vs cancellation using real PostgreSQL.
2. Expired lease reclaim vs stale worker heartbeat, completion, and retry claim.
3. Process restart with a new worker ID and fencing token; stale process cannot mutate the attempt.
4. Multi-stage run: earlier stage incomplete blocks later stage; one failed stage cannot mark the run complete.
5. Outbox processing must commit before a failover retry can be claimed.
6. Duplicate delivery and worker resume do not duplicate attempts, failover events, assignments, or task results.
7. Cancellation and run expiry prevent all subsequent provider calls.
8. Provider substitution preserves explicit Free/Paid mode and stays within both retry budgets.
9. Failure at any stage leaves a durable, reviewable run state and no false success checkpoint.
10. Worker crash, lost heartbeat, DB error, and provider timeout all fail closed.

## Release gates

- Keep worker and scheduler disabled.
- Do not make provider API calls or incur paid usage.
- Do not apply migrations to a persistent database.
- Do not enable GitHub repository writes, merge, or deployment.
- Resolve Dependency Review API Forbidden without disabling the check.
- Review repository visibility; the repository is currently public.
- Obtain independent security review before any production activation.

## Relationship to the paid tab-access proposal

Paid access must be independent of worker execution permissions. A successful subscription may unlock UI features only after a trusted payment webhook verifies the payment and records an owner-scoped entitlement. Browser state, redirect success pages, screenshots, and client-supplied payment references are not proof of payment. Entitlements need server-side expiry checks, idempotent webhook processing, refund/chargeback handling, and an auditable Admin override. Payment integration remains preview-only until an account owner or responsible adult reviews the payment provider, legal requirements, fees, and account ownership.
