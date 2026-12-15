> Historical specification only. The fixed three-identity / two-member design in this document is superseded by Phase 141, which supports unlimited verified Members and one server-configured Admin. Do not use the old fixed-slot configuration for new deployments.

# Phase 53 — Private Three-Identity Access Control

- The application is intended for exactly three OIDC identities under one configured issuer.
- Configure `ALLOWED_OIDC_SUBJECTS` as a JSON array containing exactly three unique, non-empty subject strings. Values must not contain leading/trailing whitespace and each must be at most 255 characters.
- Configure `ADMIN_OIDC_SUBJECT` as exactly one of those three values. That identity is the only administrator; the remaining two identities are members.
- The allowlist is checked against verified session claims before `PostgresUserStore.resolveVerifiedIdentity` runs. An unlisted identity is rejected before an application user row can be created.
- Missing, malformed, duplicate, too-short, too-long, or overlong allowlists, and an admin subject not present in the allowlist, cause runtime configuration to fail closed. Do not temporarily enable public signup to bootstrap the list.
- All three subjects are bound to the same trusted HTTPS `OIDC_ISSUER`. Browser-supplied IDs or role fields are never used.
- Configuration diagnostics return only variable names and status, never the configured subject values.
- Keep the values in the private hosting environment or secret manager; never commit them, expose them to the browser, or paste them into chat. Add the three verified subjects only after the identity provider has been configured and the identities have been securely verified.
- This phase does not provision OIDC, PostgreSQL, hosting, secrets, or production access. It does not apply migrations, enable provider calls/billing, enable the execution worker, merge, or deploy.
