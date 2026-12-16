# Phase 220 — Authenticated GitHub approval API and review screen

## Implemented
- Added a server-authenticated API adapter for the Phase 218 confirmation service. The owner identity comes only from trusted session middleware attached to the request; the browser cannot submit an owner ID.
- Added POST-only challenge preparation and explicit confirmation routes.
- Both routes require exact configured browser Origin, secure transport, authenticated session, CSRF verification, and a configured rate limiter. Missing dependencies fail closed.
- Preparation stores a short-lived challenge and returns a review summary plus a one-time token; it does not create an approval.
- Confirmation accepts only the challenge ID and token. Review fields are read from the server-side challenge, not re-submitted by the browser.
- Confirmation remains atomic in the Phase 219 PostgreSQL store and one-time/replay resistant.

## Route contract
- POST /api/github/write-approvals/confirmation — prepare challenge.
- POST /api/github/write-approvals/confirmation/confirm — confirm after deliberate user action.
- No GET route is exposed for either endpoint.
- Both routes are dependency-injected through `githubApprovalConfirmationApi`; production runtime remains unwired.

## Safety boundary
- No GitHub write adapter, provider call, worker, scheduler, merge, or deployment is activated.
- No production database migration is applied.
- The frontend review component is an opt-in module and requires a trusted review object from its caller; it never confirms automatically.
- Draft PR only.
