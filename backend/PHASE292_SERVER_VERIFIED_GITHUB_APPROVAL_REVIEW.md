# Phase 292 — Require server-verified GitHub approval reviews

## Finding

The explicit confirmation service validated the shape and expiry of approval review fields, but previously accepted those fields directly from the browser request. The challenge then stored the submitted values. A one-time confirmation proves the owner confirmed the displayed values; it does not prove that the selected account, repository, immutable base commit, plan digest, and manifest digest came from a trusted server-side plan.

## Change

- Require an explicit `verifyReview` server-side adapter when constructing the confirmation service.
- During challenge preparation, pass the authenticated owner ID and submitted review to that verifier.
- Validate and persist only the verifier's returned authoritative review object; never fall back to request-body fields.
- Return a generic fail-closed response if verification throws, and reject unverified reviews without creating a challenge.
- Update route tests to inject a test verifier and add regression coverage for rejected client-supplied metadata and missing verifier configuration.

## Integration requirement

Any future runtime wiring must implement `verifyReview` by resolving the authenticated owner's selected GitHub account, repository identity, immutable base SHA, and canonical server-computed plan and manifest digests. A verifier that simply echoes browser input is not a production verifier. Until that trusted resolver exists, the confirmation API must remain unwired.

## Safety

No GitHub writes, provider calls, worker, scheduler, production database, migration, merge, or deployment is enabled. Existing explicit confirmation and one-time challenge behavior remains in place behind the new verification boundary.
