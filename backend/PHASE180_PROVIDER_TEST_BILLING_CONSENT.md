# Phase 180 — Provider Test-Request Billing Consent

Status: implementation and regression tests added. Exact-head CI validation pending.

## Finding

The Providers workspace has a separate "Test a selected AI provider" endpoint that sends a live generation request through the provider gateway. Its request already selected Free or Paid mode, but the API did not require a pre-call Free-tier risk acknowledgement or trusted server-side approval for Paid mode.

## Backend changes

- `createProviderManagementApi` accepts an optional trusted `authorizePaidUsage` callback.
- Free-mode generation now requires `acknowledgedFreeTierRisk: true` before calling the gateway.
- Paid-mode generation requires explicit client acknowledgement and a trusted server-side authorization callback returning true for the exact authenticated user and provider profile.
- Missing/failed trusted approval returns HTTP 403 before the gateway call.
- Production runtime does not inject `authorizePaidUsage`, so paid test requests remain blocked by default.
- Safe error mapping now handles the explicit 403 authorization denial.

## Frontend changes

- Provider test generation only offers ready Free-tier profiles in this preview.
- Paid mode displays that requests require trusted server-side adult approval and cannot start a generation request.
- Added an unchecked Free-tier billing-risk acknowledgement.
- The Send Test Request button remains disabled until a Free-tier profile and acknowledgement are present; changing the selected mode clears the acknowledgement.
- The API request includes the explicit acknowledgement.

## Regression coverage

- Free-tier generation without acknowledgement is rejected before the provider gateway is called.
- Paid generation is rejected before the gateway when trusted server-side approval is absent, even if the client claims to acknowledge cost.
- Paid generation can pass isolated unit tests only when both client acknowledgement and a trusted injected server approval succeed.
- Existing same-mode manual failover tests now include explicit Free-tier risk acknowledgement.

## Safety

No live provider request or paid usage was performed by this phase. No trusted paid-usage approval is configured in production runtime. Free-tier use may still incur charges; the UI discloses this and asks users to review provider terms with a parent or guardian. Worker/scheduler remain disabled; no GitHub writes, persistent migration, merge, or deployment occurred.
