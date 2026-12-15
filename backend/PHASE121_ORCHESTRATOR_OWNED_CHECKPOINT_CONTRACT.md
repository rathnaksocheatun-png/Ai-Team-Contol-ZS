# Phase 121 — Orchestrator-Owned Checkpoint Contract

## Decision

**NOT READY — contract only; no runtime integration or activation.**

This document defines the minimum trusted boundary required before the durable provider-failover store can be connected to provider execution. It does not implement a stage runner, call a provider, enable a worker, apply a migration, or authorize GitHub writes.

## Reviewed source and validation state

- Source baseline inspected before this document: `da6a70cc0ceddee20dd940caf3f41e8ba971b02c`.
- This Phase 121 document was committed as `fb30e6354ec01c4dcb1a0bbc814bfad5aaa6340b`.
- On the inspected baseline only: Backend Tests passed; CodeQL passed; Dependency Review failed with GitHub API `Forbidden`.
- The new documentation commit requires its own exact-head CI check; prior CI results do not validate it.
- Pull request #38 remains open, Draft, and unmerged. Its base is `phase-35-worker-runtime-integration`.
- Repository visibility was previously observed as **public**. The owner should review visibility before placing private project data or secrets in the repository.

## Current implementation facts

1. `AIProviderGateway.generate()` resolves one selected profile, reads its credential, invokes one adapter, and validates one response. It has no durable assignment lookup, failover classification, transition, or recovery.
2. `createAITeamOrchestrator().execute()` runs three specialist calls concurrently with `Promise.all`, then runs the coordinator. It returns reports in memory; it does not persist per-stage completion or durable idempotency keys.
3. `PostgresProviderFailoverStore` accepts a caller-provided checkpoint string. Its transaction locks the execution run and assignment and records a versioned transition, but it cannot prove that a stage has durably completed.
4. `PostgresExecutionQueueStore.finish()` may requeue failed work. The current queue contract does not by itself make external provider calls or future GitHub side effects idempotent.
5. Production runtime constructs the gateway and an execution worker with `enabled: false`; its handler deliberately throws `execution_handler_not_configured`. The failover store is not injected.
6. `createAIProviderExecutionPlan()` remains plan-only: provider calls, credential resolution, and GitHub writes are disabled.

## Required trusted stage model

A future execution orchestrator must own a finite, explicit stage sequence. Every stage must have:

- A stable stage ID and monotonically increasing sequence number.
- The approved task ID, plan digest, execution-run ID, role, and selected provider-profile ID.
- A unique idempotency key scoped to the execution run and stage.
- A durable state machine: `pending`, `running`, `completed`, `failed`, or `cancelled`.
- A bounded attempt count, lease/worker fencing token, start time, completion time, and output digest.
- A cancellation check before dispatch and before committing completion.
- A sanitized result reference; credentials and raw secret material must never enter checkpoint records.

Only the trusted server-side orchestrator may mint a checkpoint ID. A checkpoint is valid only after the stage result, output digest, and stage-completed state have been durably committed and independently verified. Client input, provider output, worker-supplied strings, or a guessed stage name are never proof of completion.

## Atomicity and retry rules

The stage-completion record and provider-assignment transition must be committed atomically in one database transaction, or coordinated through a transactional outbox with idempotent consumers and explicit reconciliation.

The transition must use:

- Owner-scoped execution-run and provider-profile references.
- Expected assignment version / compare-and-swap.
- The same explicit billing mode as the original assignment (`free_tier` stays Free; `paid` stays Paid).
- A ready, enabled backup profile from a different provider family.
- A positive, typed classification of only temporary `rate_limited` or `quota_exceeded` responses.
- A unique correlation/idempotency key so a retried stage cannot create duplicate failover events or duplicate external work.

Never fail over on authentication, authorization, billing, malformed-request, timeout, cancellation, network ambiguity, or output-validation errors. Ambiguous outcomes must be reconciled before retrying a provider call; do not assume that a timed-out request had no effect.

Recovery to the preferred provider is a separate, audited transition at another verified durable boundary. It must not interrupt an in-flight stage.

## Cancellation and approval invariants

- Cancellation wins over a not-yet-committed stage completion or provider switch.
- A cancelled run must not be requeued or resumed by stale workers.
- Every stage remains bound to the original approved plan digest, selected GitHub account/repository, and execution confirmation.
- Provider failover may not broaden task scope, increase spend, or change Free/Paid mode.
- This contract does not authorize repository writes. Any later GitHub write workflow needs its own narrowly scoped, approval-bound, idempotent stage design.
- PR merge and Production deployment remain separate human-only approvals.

## Required tests before integration

- Checkpoint cannot be minted before durable stage completion.
- Client/provider-supplied checkpoint IDs are rejected as proof.
- Stage result and assignment transition roll back together on failure.
- Concurrent transitions and stale versions are rejected safely.
- Duplicate stage retries do not duplicate provider work or audit events.
- Worker lease fencing prevents stale workers from completing a stage.
- Cancellation racing with completion or failover cannot revive the run.
- Only positively classified rate-limit/quota errors trigger same-mode, different-family failover.
- Auth, billing, timeout, cancellation, network ambiguity, and output-validation failures never trigger failover.
- Preferred-provider recovery is versioned, audited, and occurs only at a verified boundary.
- Owner isolation and cross-user profile/run references are rejected.
- Real PostgreSQL rehearsal uses separate physical connections before migration approval.

## Explicitly not done in Phase 121

- No source-code execution path was added.
- No provider API or paid API was called.
- No credentials or secrets were read or added.
- Migration 020 was not applied.
- No database, worker, scheduler, GitHub write, merge, or deployment was enabled.
- PR #38 remains Draft and unmerged.

## Next gate

First implement and independently test the durable stage ledger and orchestrator-owned checkpoint issuer. Only after that contract passes real PostgreSQL concurrency and retry rehearsals should a separate phase integrate it with provider failover. Dependency Review's `Forbidden` result and repository visibility must also be resolved by the repository owner/admin before release consideration.
