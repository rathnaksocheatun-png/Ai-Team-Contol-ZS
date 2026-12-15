# Phase 196 — CI Regression Fixes and Approval Lifecycle Review

## Verified CI failures on Phase 195
The exact PR #45 merge commit reported:
- Backend Tests: 807 passed, 3 failed.
- PostgreSQL integration job: passed.
- CodeQL: passed.
- Dependency Review: failed (existing repository/API permission blocker; do not bypass).

## Corrections
- The HTTP route test previously injected a CSRF verifier that always returned true, so it did not actually test the missing-token case. The fixture now checks the session-bound test token header, making the test meaningful.
- The migration catalog tests still expected 33 migrations after migration 034 was added. Counts and the ordered version list now include 034.

## Safety and rollout
- No application migration is applied to a persistent database.
- No worker/scheduler, GitHub write adapter, provider call, paid usage, merge, or deployment is enabled.
- PR remains Draft and must pass exact-head tests and independent review before any release action.

## Next lifecycle hardening
The durable approval store still needs explicit expiry transition/audit behavior and stronger concurrency tests. This is not implemented by this CI repair.
