# Phase 181 — Build Planner Role Routing

Status: implementation and unit assertion added. Exact-head CI validation pending.

## Change

Build draft-plan generation now explicitly invokes the provider gateway with:
- `role: "planner"`
- `taskType: "website_app_bot"`

Previously, the gateway call inherited its default developer/general role even though the user-facing request was a planning operation. The explicit planner role applies the existing five-agent planner contract: plan only, no file edits, no GitHub writes, no execution, and clearly stated assumptions, risks, tests, and human review points. The website/app/bot task contract is also applied consistently.

## Validation

The task API unit fixture now asserts the exact planner role and task type. The gateway remains mocked in unit tests; no live provider request is made.

## Safety

Existing billing-consent checks remain before the gateway call. Paid planning still requires trusted server-side adult approval and remains disabled in production composition. Free-tier planning requires the explicit cost-risk acknowledgement. No GitHub writes, worker activation, persistent migration, merge, or deployment occurred.
