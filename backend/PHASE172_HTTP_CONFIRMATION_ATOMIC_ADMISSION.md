# Phase 172 — HTTP Confirmation and Atomic Admission Integration

Status: HTTP-level PostgreSQL integration coverage added. Exact-head workflow validation is pending.

## Changes

- Extended the disposable PostgreSQL atomic-admission integration to submit confirmation requests through the actual Node HTTP server route instead of calling only the confirmation API method directly.
- The test authenticates the HTTP request as the fixture owner and supplies an explicit same-origin and CSRF verifier.
- Wrong Origin is rejected with HTTP 403 before the confirmation API runs.
- Missing/invalid CSRF is rejected with HTTP 403 before the confirmation API runs.
- Two concurrent, valid HTTP confirmation requests race for the same one-time challenge; the expected result is one HTTP 202 admission and one HTTP 409 conflict.
- The accepted HTTP response is asserted to keep `executionStarted`, provider calls, and GitHub writes disabled.
- The existing real PostgreSQL assertions continue to verify one durable authorization, one queued transition, one outbox event, and one-time challenge consumption.
- Worker authorization tests then verify a valid run can be claimed, revoked authorization fences heartbeat/finish, and missing/expired/digest-mismatched authorization cannot receive a worker lease.

## Safety

- This runs only against the disposable PostgreSQL 16 CI service.
- Production worker and scheduler remain disabled.
- No provider calls, paid usage, GitHub writes, persistent database migration, merge, or deployment occurred.
- PR #38 remains Draft and unmerged.

## Remaining validation

- Confirm the latest exact-head Backend unit and PostgreSQL integration jobs pass.
- Dependency Review still requires resolution of the GitHub API 403 without disabling or bypassing the check.
- HTTP integration here uses a trusted test authenticator and CSRF adapter; production OIDC/session-cookie/CSRF composition still requires independent review.
