# Phase 167 — Durable Execution Authorization and Atomic Queue Admission

Status: security contract and implementation plan. No execution is enabled by this phase.

## 1. Current boundary

The current confirmation API deliberately records consent only. It returns `executionStarted: false`. The queue store requires a trusted confirmation verifier, but the production runtime's verifier remains fail-closed. Do not treat a successful confirmation response as a queued or running execution.

The current challenge is consumed separately from the queue transition. A future implementation must eliminate this split boundary before execution can be enabled.

## 2. Required transaction contract

Implement a single PostgreSQL transaction for the transition from `awaiting_execution_confirmation` to `queued`. The transaction must:

1. Authenticate the owner from the server-verified session; never accept a user ID from the request body.
2. Lock the exact run row using owner scope and `SELECT ... FOR UPDATE`.
3. Verify the run is still pending, unexpired, not cancelled, and bound to the approved task and repository.
4. Verify a server-issued, short-lived, one-time challenge by its hash. Bind it to owner, run, immutable plan digest, immutable assignment digest, policy version, and expiry.
5. Verify the required acknowledgements and the active Build entitlement inside the transaction or through a transaction-safe authoritative entitlement check.
6. Consume the challenge and create a durable authorization record with a unique run binding.
7. Transition the same run to `queued` and create an outbox event in the same transaction.
8. Commit once. Any failure rolls back challenge consumption, authorization, queue transition, and outbox insertion together.

The authorization record must never contain the raw challenge. Store only cryptographic hashes and bounded, non-secret policy metadata.

## 3. Authorization record contract

Proposed record fields:

- authorization ID and execution run ID (unique authorization per run)
- owner user ID
- plan SHA-256 and assignment SHA-256
- challenge hash reference or one-time challenge ID
- policy version and explicit acknowledgement flags
- entitlement decision reference and checked-at timestamp
- created-at and expires-at timestamps
- terminal state: `admitted`, `revoked`, or `expired`

The record must be immutable except for a narrowly defined terminal transition. A revoked or expired authorization cannot be reactivated. Reauthorization requires a new challenge and a new approved run revision/digest.

## 4. Queue and outbox invariants

- Queue admission is possible only through the atomic transaction described above.
- No public or internal route may call a weaker enqueue method.
- Worker claim must re-check the durable authorization, run owner, run state, authorization expiry, cancellation state, and approved digest.
- Claim and authorization verification must be transactionally consistent; a revoked or expired authorization cannot be claimed.
- Outbox delivery is at-least-once. Consumers must be idempotent and deduplicate by immutable event ID.
- An outbox event is not permission to bypass authorization checks.
- No provider call or GitHub write may occur before a separately approved execution policy is present.
- The default production configuration remains disabled and fail-closed.

## 5. Cancellation, expiry, and race handling

| Race | Required outcome |
|---|---|
| Two concurrent confirmations | Exactly one transaction admits the run |
| Challenge replay | Rejected; no second queue row/event |
| Cancellation wins row lock first | Admission rejected |
| Admission wins row lock first | Cancellation transitions queued run to cancelled |
| Challenge expires before transaction validation | Admission rejected |
| Entitlement expires before authoritative check | Admission rejected |
| Plan or assignment changes | Digest mismatch; admission rejected |
| Outbox delivery repeats | One logical worker action only |
| Worker claims after cancellation | Claim rejected |
| Authorization revoked before claim | Claim rejected |
| Stale worker attempts completion | Existing lease/fencing checks reject it |

All race outcomes must be verified using real PostgreSQL transactions with independent connections, not only mocked query assertions.

## 6. Required tests

- Atomic rollback at every transaction step.
- Concurrent duplicate confirmation with one winner.
- Challenge replay and cross-owner replay.
- Expired challenge and expired run.
- Changed plan and assignment digest.
- Cancellation-vs-admission lock ordering.
- Entitlement revocation/expiry-vs-admission.
- Duplicate outbox delivery and consumer idempotency.
- Authorization revocation-vs-worker claim.
- Stale worker fencing after lease reclaim.
- Owner isolation under row-level security where applicable.
- No provider, billing, or GitHub side effects during preflight, challenge, confirmation, or failed admission.

## 7. Integration requirements

Before replacing the fail-closed verifier:

- Add the migration to the reviewed migration catalog, without applying it.
- Add a transaction-capable authorization repository.
- Add a dedicated admission service that owns the transaction boundary.
- Route all queue admission through that service.
- Remove or make inaccessible any legacy enqueue path that can bypass the admission service.
- Add real PostgreSQL concurrency tests and rollback tests.
- Review entitlement locking/consistency with the subscription store.
- Verify cancellation and worker claim use a consistent lock order to avoid deadlocks.
- Keep production runtime worker `enabled: false`.

## 8. Prohibited actions in this phase

No migrations are applied. No queue worker is activated. No live AI provider calls, charges, GitHub writes, merge, or deployment are performed. Do not weaken the verifier, skip checks, or make the PR ready for merge.

## Exit criteria

Phase 167 is a complete security contract only. It is not an execution authorization implementation and does not make the product production-ready. Implementation may proceed only with the transaction, concurrency, rollback, entitlement, and worker-claim evidence listed above.
