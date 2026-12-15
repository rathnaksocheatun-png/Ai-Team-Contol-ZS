# Phase 179 — Build Planner Billing Consent and Entitlement Enforcement

Status: implementation and regression tests added. Exact-head CI validation pending.

## Finding

The Build task-planning endpoint called the selected provider gateway before the user approved the generated task plan. The provider profile could be classified as paid, but the request did not bind an explicit billing-mode acknowledgement or a trusted server-side approval for paid planning. The frontend also offered both Free-tier and Paid profiles for planning without a separate pre-call acknowledgement.

## Backend changes

- `createTaskApi` now requires a trusted Build entitlement checker at construction; missing entitlement dependency fails closed.
- Every planning request must state the exact billing mode recorded on the selected server-side provider profile.
- `free_tier` planning requires explicit `acknowledgedFreeTierRisk: true`; the backend rejects before calling the provider if it is absent.
- `paid` planning requires both explicit client acknowledgement and a trusted injected `authorizePaidPlanning` function returning true for the authenticated user and exact profile/provider.
- Production runtime does not inject `authorizePaidPlanning`, so paid planning remains disabled by default. A client checkbox alone cannot enable paid calls.
- Unknown or unclassified billing modes are rejected before provider invocation.
- Execution preflight now also requires a trusted Build entitlement checker at construction rather than treating a missing checker as allowed.

## Frontend changes

- Build planning offers only verified profiles classified as `free_tier`.
- Paid profiles remain hidden from the planning selector until trusted server-side adult approval is configured.
- Added an unchecked acknowledgement that Free-tier quotas and billing rules may still result in charges.
- The plan button remains disabled until a Free-tier profile is selected and the acknowledgement is checked.
- The request sends the selected profile's explicit `free_tier` mode and acknowledgement.

## Regression coverage

- Free-tier planning without acknowledgement is rejected before the provider gateway is called.
- Client-selected billing mode differing from the stored profile is rejected before provider invocation.
- Paid planning is rejected even if the client claims to acknowledge cost when trusted server-side approval is absent.
- Paid planning can proceed in isolated unit tests only when both client acknowledgement and the injected trusted server approval return true.
- Missing Build entitlement checker causes API construction to fail closed.

## Safety boundary

No live provider request or paid usage was performed by these changes. The production runtime still does not configure paid-planning approval. Free-tier acknowledgement is a disclosure, not a guarantee of zero cost. The UI tells users to review provider terms with a parent or guardian. Worker and scheduler remain disabled; no GitHub write, persistent migration, merge, or deployment occurred.
