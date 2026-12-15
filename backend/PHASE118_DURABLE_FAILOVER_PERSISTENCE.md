# Phase 118 — Durable Provider Failover Persistence

## Delivered on the feature branch
- Added migration 020 for owner-scoped task provider assignments and provider failover audit events.
- Added a PostgreSQL store that saves the preferred provider separately from the active provider.
- A failover transition accepts only positively classified temporary limit reasons: rate_limited or quota_exceeded.
- Candidate profiles must be enabled, ready, owned by the same user, and explicitly match the assignment's free_tier or paid mode.
- A second profile from the same provider is not treated as an independent backup.
- Updates use a transaction, lock the execution run and assignment, check the expected version, update the checkpoint, and append an audit event.
- Recovery can restore the preferred provider only through an explicit checkpoint-bound call after the preferred profile is ready again.
- Reads are owner-scoped and event history is bounded.

## Deliberate non-activation
- Migration 020 is not applied to any database.
- The store is not wired into AIProviderGateway, task orchestration, or the execution worker.
- No automatic health polling, retry scheduler, provider API call, or real failover is active.
- A caller must only invoke a transition at a verified safe stage boundary; this store persists the supplied checkpoint but does not independently prove the worker reached that boundary.
- The execution worker remains disabled. Provider calls and GitHub writes remain disabled.
- No secrets, paid APIs, external database, merge, or deployment were used.

## Validation boundary
- Unit tests were added for owner-scoped initialization, same-mode transactional switching, temporary-limit-only gating, optimistic versioning, and bounded audit reads.
- GitHub Actions has not reported a run for the exact latest PR head yet. These new tests are therefore not reported as CI-passing.
- The PR currently reports mergeable=false. Do not merge or change the PR base while this needs investigation.
- A database migration rehearsal against disposable PostgreSQL and independent review are required before integration or activation.
