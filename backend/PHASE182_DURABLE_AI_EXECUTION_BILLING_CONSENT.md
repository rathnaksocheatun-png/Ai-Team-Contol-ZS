# Phase 182 — Durable Billing Consent for AI Team Execution

Status: backend enforcement and regression coverage added. Exact-head CI validation pending.

## Security finding

The AI team assignment validator checked that four selected profiles had a known and consistent billing mode, but the execution preflight path did not require a billing-risk acknowledgement. More importantly, the approved execution context loader could accept Paid profiles after a run was claimed. The worker is currently disabled, but this was a future activation hazard.

## Preflight enforcement

- All four roles must continue to use distinct, verified provider profiles and the same explicit billing mode.
- The request billing mode must exactly match the saved profiles.
- Only `free_tier` AI team execution is admitted in this phase.
- The user must explicitly acknowledge that Free-tier quotas and billing rules may still incur provider charges.
- The acknowledgement is persisted inside each immutable role assignment as `billingRiskAcknowledged: true`, alongside the already persisted `billingMode: "free_tier"`.
- Missing acknowledgement, mode mismatch, Paid mode, or unclassified mode is rejected before an execution run is created.
- Paid execution is denied even when the client claims to acknowledge cost. There is no durable trusted adult-approval mechanism for paid execution yet.

## Worker-side enforcement

The approved execution context loader independently verifies the durable run assignments before constructing provider context:
- Exactly four persisted assignments must be present.
- Every assignment must explicitly state `billingMode: "free_tier"`.
- Every assignment must contain `billingRiskAcknowledged: true`.
- Every currently loaded profile must still be Free tier.
- Paid or unclassified provider execution is rejected even if a stale or manually constructed run reaches the worker loader.

This second check is deliberate defense in depth. Client-side consent is not treated as trusted authorization, and a database run cannot silently gain paid-provider permission.

## Tests added

- Free-tier acknowledgement required before run creation.
- Paid mode rejected even when the client supplies a paid-cost acknowledgement.
- Billing mode must match all four saved profiles.
- Persisted assignments carry the acknowledgement.
- Context loader rejects Paid assignments.
- Context loader rejects missing durable acknowledgement.
- Existing owner, task digest, approval, lease, cancellation, and secret-reference isolation tests remain.

## Safety boundary

No live provider call or paid usage was performed. The production worker remains disabled. No GitHub writes, persistent migration, merge, or deployment occurred. This phase does not authorize Paid usage; enabling it later requires a durable server-side adult approval design, persistence, revocation, and independent review.
