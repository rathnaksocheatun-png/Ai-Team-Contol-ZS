# Phase 142 — Server-Side Paid Feature Entitlements

## Implemented
- Added an authenticated, same-origin `GET /api/subscriptions/me` endpoint. It returns only the signed-in user's own entitlement records and feature states.
- The endpoint reports Build and Design Slide entitlement state from the PostgreSQL store; Train AI is always reported as free.
- Wired the subscription status API into the production runtime. Database errors fail closed for paid-feature access.
- Existing Build task APIs already check the authenticated user's active `build` entitlement before listing, reading, planning, or approving tasks.
- Added a Design Slide entitlement check to the private Office/PDF/PPTX upload API before upload and metadata reads. The gate uses the verified session's user ID, never a client-supplied owner.
- Added tests for owner-scoped subscription status, same-origin access, free Train AI, Build/Design Slide entitlement denial, and subscription lookup failures.
- Fixed refund/chargeback handling so a reversed checkout revokes only entitlements whose current source checkout is that exact checkout. It no longer revokes a newer, unrelated purchase by the same user.

## Still not enabled
- No payment provider has been selected or connected. There is no checkout URL, payment collection, signed webhook endpoint, or provider signature-verification adapter in production.
- `applyVerifiedPaymentEvent` is an internal store operation and MUST only be called by a future trusted webhook adapter after provider signature verification, timestamp/replay checks, event ownership and amount/currency validation. It is not exposed to browsers.
- The current subscription UI is preview-only. Users cannot pay or unlock features yet. Do not accept money or claim the paid flow is live.
- Design Slide generation/export remains disabled by its existing content-preservation and processing gates. A valid entitlement alone does not enable unsafe or unfinished processing.
- No database migration was applied. Migration `029_subscription_entitlements.sql` already exists in the repository and still requires normal migration review/approval before any persistent database change.

## Security and release gates
- Continue checking entitlements on every protected server operation. UI badges are not authorization.
- Use the exact authenticated application user ID for ownership; never accept user IDs, roles, price, duration, currency, or feature lists from the browser.
- A future webhook adapter must verify provider signatures using raw request bytes, enforce timestamp tolerance, use event idempotency, bind events to server-created checkout intents, and reject mismatched amount/currency/provider/checkout state.
- Keep Train AI outside the paid feature list.
- Keep the PR Draft and unmerged. No provider calls, payment processing, migration application, worker activation, merge, or deployment was performed.