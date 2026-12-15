# Phase 142 — Server-Side Paid Feature Entitlement Foundation

## Product plan catalog
- `weekly_7d`: USD 0.49, exactly 7 days.
- `monthly_1m`: USD 0.99, one calendar month.
- `quarterly_3m`: USD 2.49, three calendar months.
- Every paid plan grants both paid feature keys: `build` and `design_slide`.
- `train_ai` is intentionally not part of the paid feature set.
- Price and duration are derived only from the server-side plan catalog; browser-supplied amount, currency, feature list, and expiry are never trusted.

## Implemented foundations
- Added migration `029_subscription_entitlements.sql` for owner-scoped checkout intents, unique provider event IDs, and Build/Design Slide entitlements.
- Added a PostgreSQL store for server-created checkout intents, provider checkout binding, idempotent verified payment events, calendar interval renewals, active entitlement checks, and reversal handling.
- Added a webhook boundary that accepts raw bytes only and delegates signature verification plus event normalization to a provider-specific trusted adapter.
- Wired Build task listing, retrieval, planning, approval, execution preflight, run listing, cancellation, and confirmation through server-side `build` entitlement checks in production runtime.
- If the entitlement store is unavailable, feature access returns false; paid Build APIs deny access.
- A verified refund or chargeback conservatively revokes paid feature access for that user pending manual review.

## Not enabled yet
- No payment provider has been selected or connected. There is no public checkout endpoint, payment redirect, live webhook route, or ability to accept money.
- Checkout intent and webhook store functions are not exposed to browser callers.
- The Design Slide processing endpoint does not yet exist; its UI remains marked locked, and the same entitlement key is reserved for its future server APIs.
- The migration is committed for review but has not been applied to any persistent database.
- No worker activation, provider API usage, paid billing, merge, or deployment occurred.

## Required before real billing
- Account owner/responsible adult must select and own the payment provider account and review fees, tax/legal requirements, refund/chargeback policy, and provider-supported webhooks.
- Implement a provider-specific checkout adapter that creates a provider checkout only from a server-created, owner-bound intent.
- Verify webhook signatures against the provider's official raw-body signature scheme, enforce timestamp/replay windows, map provider checkout IDs back to server intents, and reject amount/currency mismatches.
- Add sandbox integration tests, replay tests, webhook ordering tests, refund/chargeback tests, and end-to-end feature-gate tests.
- Keep the app in preview until the account owner separately approves live billing and deployment.