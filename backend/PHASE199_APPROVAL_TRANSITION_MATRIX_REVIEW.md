# Phase 199 — Approval Transition Matrix Review

Status: review-only; no runtime, schema, or workflow behavior changed.

## Scope

Record the currently implemented approval state transitions from the PostgreSQL store and compare them with the database constraints. This document describes observed behavior; it does not declare that every transition is the desired product or compliance policy.

## Observed transition matrix

| Current state | Operation / condition | Resulting state | Event written |
| --- | --- | --- | --- |
| No record | Create valid owner-bound approval | approved | created |
| approved | Consume with matching owner, account, repository, base, plan, manifest, scopes, and before expiry | consumed | consumed |
| approved | Consume after expiry | expired | expired |
| approved | Revoke | revoked | revoked |
| consumed | Revoke | revoked | revoked |
| expired | Revoke | revoked | revoked |
| revoked | Revoke again | unchanged; operation returns false | none |
| consumed / expired / revoked | Consume | unchanged; operation returns false | none |

The store locks the approval row during consume and revoke. The successful consume state change and its event are committed in one transaction. The expiry transition and its event are also committed together. Revoke writes its event in the same transaction as the state update.

## Important implementation observations

- Revoke currently accepts any existing state other than `revoked`, including `consumed` and `expired`. The store does not clear `consumed_at` when a consumed record becomes revoked.
- The schema requires `consumed_at` for `consumed` and `revoked_at` for `revoked`, but it does not prohibit historical lifecycle timestamps from remaining populated after a later transition.
- Expiry is materialized when a consume attempt observes an expired, still-approved record. This reviewed store path does not implement a background expiry sweep.
- A revoked record cannot be revoked twice through this store method, and a non-approved record cannot be consumed again.
- These are implementation facts, not a decision that a consumed grant should be relabeled revoked or that the current timestamp semantics are the final audit contract.

## Decisions requiring an accountable owner

Before any production write path is considered, an authorized product/privacy/operations owner should decide:

1. Whether revoke-after-consume is intended to mean retrospective disablement, administrative closure, or should be rejected.
2. Whether a consumed approval should retain both `consumed_at` and `revoked_at`, and how clients should interpret that combination.
3. Whether expiry must be materialized only on attempted consumption or also through a separately approved maintenance process.
4. Whether the database should enforce a stricter state/timestamp matrix, and how any such constraint would be migrated and tested.
5. Which API response and event semantics should represent already-consumed, expired, or revoked records without leaking another owner's record existence.

No policy choice is made here. Do not infer legal retention requirements or immutable-audit guarantees from the current schema.

## Validation plan for any future behavior change

- Add unit tests for every allowed and rejected transition.
- Add disposable-PostgreSQL tests for transaction atomicity, row-lock races, and final event/state agreement.
- Test migration constraints against existing fixture states before proposing any migration.
- Keep cleanup, archival, expiry workers, and production writes disabled until separately reviewed and explicitly authorized.
- Require human review of the transition policy and a separate rollout approval before persistent migrations or runtime activation.

## Safety boundary

- Documentation only: no SQL migration, runtime source, or test behavior changed in this phase.
- No persistent database was accessed or migrated.
- No GitHub write adapter, provider call, paid usage, worker, or scheduler was enabled.
- No workflow permissions were broadened.
- The follow-up PR must remain Draft; no merge or deployment is performed.
