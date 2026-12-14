# Phase 66 — Provider Limit Persistence

Status: migration 016 and an owner-scoped PostgreSQL provider-limit store are added with transaction locking and append-only event writes. Automatic failover routing, durable request assignment, stage-boundary restoration, and worker integration remain disabled.

## Migration 016

- Adds owner-consistent provider status rows and append-only status events.
- Adds a composite `(profile_id,user_id)` reference so one member cannot access another member's provider telemetry.
- Stores only allowlisted provider/status/error metadata, timestamps, retry hints, bounded correlation IDs, and attempt numbers.
- Does not store credentials, prompts, raw provider response bodies, or inferred quota percentages.
- Migration is not applied to any database. It requires review and staging rehearsal before use.

## Remaining Phase 66 blockers

1. Add and run tests for the PostgreSQL store, including ownership rejection, transaction rollback, and bounded audit history.
2. Add durable idempotent logical-request assignments with original and temporary provider IDs.
3. Implement safe stage-boundary restoration and prevent duplicate stage submissions under concurrency.
4. Integrate gateway failover only after the assignment store is complete.
5. Add end-to-end tests for same-billing-mode failover and recovery.
6. Connect UI to live authenticated telemetry without fabricated quota values.
7. Rehearse migration 016 against a disposable/staging database before applying it to any live database.
8. Keep worker disabled until review and all acceptance tests pass.

PR #38 remains Draft and must not be merged or deployed automatically.

Migration catalog review assertions now include migration 016; provider-limit-store pagination tests use the default bounded page size when zero is supplied.
