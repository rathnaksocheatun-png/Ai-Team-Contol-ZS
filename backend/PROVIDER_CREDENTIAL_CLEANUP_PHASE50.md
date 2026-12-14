# Phase 50 — Provider Cleanup Operations & Dead-letter Recovery

## Changes
- Added owner-scoped dead-letter listing with bounded result limits.
- Added an explicit dead-letter retry operation. A retry returns the job to pending, clears its lease, resets the attempt counter, and makes it due immediately.
- Both operations require an injected admin authorization check and derive owner scope from verified actor context; they do not accept an owner ID from request input.
- Dead-letter responses expose only job ID, provider, reason, attempt count, allow-listed error code, and timestamps. They never expose secret references or credential data.
- Retry remains subject to the cleanup processor's live profile-reference check; it cannot force deletion.

## Deliberate non-activation
- These operations are service-layer building blocks only; no HTTP route, admin role provider, or UI action is enabled.
- No worker, timer, background loop, database connection, migration execution, provider API call, credential, billing, merge, or deployment was enabled.
- Production activation requires a real verified-admin authorization adapter, transaction/locking protection for profile-reference races, audit retention, monitoring, and an operator recovery runbook.
