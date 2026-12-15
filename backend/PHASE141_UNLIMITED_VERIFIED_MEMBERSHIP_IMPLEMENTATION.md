# Phase 141 — Unlimited Verified Membership Implementation

## Implemented in the review branch
- Replaced the fixed three-subject identity allowlist with a trusted HTTPS issuer plus one server-configured Admin subject.
- Any non-empty, bounded subject returned by the trusted OIDC verifier from that issuer may create/resolve its own application account.
- Exactly one Admin remains defined by the server-side Admin subject. Browser-supplied role fields are not consulted.
- Replaced the fixed three-slot Admin dashboard with a database-backed member query and stable cursor pagination.
- Enforced a maximum page size of 100 and default page size of 50; the Admin API returns only the current bounded page and an opaque next cursor.
- Updated the Admin UI and client to load further pages on demand.
- Existing app_users schema already has no member-count cap; no database migration is required solely to remove the former application-level three-identity cap.

## Security and rollout boundaries
- The OIDC verifier must continue validating signature, issuer, audience, nonce/state, and expiry before `isAllowed` runs.
- The shared authentication rate limiter must be configured in production; add provider-side abuse monitoring and CAPTCHA/risk checks only if the owner-approved identity provider and threat model require them.
- Admin authorization remains bound to one configured subject. Do not create role-edit endpoints or allow Member self-promotion.
- Member listing is Admin-only and bounded; no auth subjects, bearer tokens, or secret material are returned.
- Existing user-owned data constraints and Train AI row-level security remain unchanged.
- The branch still needs full CI validation and review of all older phase documentation/tests that may describe the retired three-user model.
- No migrations were applied, public production registration was not enabled, payment processing was not connected, and no provider calls, worker activation, merge, or deployment occurred.

## Manual production configuration change required later
- Remove the obsolete `ALLOWED_OIDC_SUBJECTS` environment variable after the new build has been reviewed and deployed under a separately approved rollout.
- Retain exactly one secure `ADMIN_OIDC_SUBJECT` value in the private hosting secret manager. Never paste identity subjects or credentials into chat or commit them.