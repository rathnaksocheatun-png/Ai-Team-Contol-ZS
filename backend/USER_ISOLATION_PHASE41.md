# Phase 41 — Authentication Security Testing & User Isolation

## Changes
- Verified authentication middleware now rejects missing, blank, oversized issuer/subject claims before identity lookup.
- Invalid user-store results and identity-resolution failures fail closed as unauthorized.
- Application identity continues to be derived only from verified issuer + subject, never request body or caller-supplied headers.
- PostgreSQL provider profile listing now selects and returns the stored billing_mode; previously the list query omitted that column and profiles appeared as unknown even when correctly classified.
- Added tests for malformed identity claims, untrusted caller identity, and owner-scoped profile listing with billing-mode preservation.

## Isolation boundary
- Provider profile reads/writes/deletes are scoped by both owner user_id and profile id.
- Task list/get/approval operations are scoped to the authenticated owner.
- GitHub account lookup and provider profile lookup in task planning use the authenticated owner ID.
- Cross-owner resource lookups should return not_found without revealing whether another user's resource exists.

## Not activated
- Tests use mock PostgreSQL pools and local fixtures only.
- No production database, OIDC provider, API key, provider call, paid service, or migration was configured or used.
- Login/provider/task/execution runtime routes remain disabled by default; AI Worker remains disabled.
- PR remains draft; no merge or deployment.
