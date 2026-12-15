# Phase 37 — User-controlled Free / Paid provider modes

## Behavior
- Every provider profile records an explicit billing classification: `unknown`, `free_tier`, or `paid`.
- A generation request must select `mode: "free"` or `mode: "paid"` and a specific ready profile.
- The selected profile must match the requested mode. Existing profiles default to `unknown` and cannot be used until the user classifies them.
- If a provider returns a rate-limit or quota-style error, the API stops the request and returns same-mode eligible alternatives.
- The user must explicitly choose the next provider. Automatic fallback is disabled, especially across free and paid modes.

## Cost and quota truth
- The `free_tier` classification is the user's declaration about their provider account, not a guarantee that the provider will never bill.
- Free quotas, eligibility, and rate limits are provider-controlled and can change. Some providers may require billing details or paid access.
- The app cannot reliably inspect a provider account's remaining free quota in advance. Never describe free mode as unlimited or guaranteed zero-cost.
- Paid mode is a separate explicit choice. No paid API credential or billing activation is part of this phase.

## Security and release boundary
- Credentials remain server-side in the encrypted vault; public profile responses contain no secret or vault reference.
- Mode mismatch is rejected before vault access and before provider invocation.
- Alternative lists contain only the authenticated user's own ready profiles and only profiles matching the currently selected mode.
- No AI API calls are performed by unit tests; all tests use injected mocks.
- The execution worker remains disabled. No repository editing, branch creation, PR creation, merge, or deployment is activated by this phase.
- Migration `011_provider_modes_and_xai.sql` must be applied only through the reviewed migration process before using the new billing-mode column in a real database.
