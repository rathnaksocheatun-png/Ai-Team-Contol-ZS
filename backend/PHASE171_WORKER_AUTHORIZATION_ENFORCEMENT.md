# Phase 171 — Durable Authorization Enforcement at Worker Boundaries

Status: implementation committed on the existing Draft PR branch. Exact-head CI and disposable PostgreSQL integration results are pending; this phase is not release-approved.

## Changes

- Disabled the legacy `PostgresExecutionQueueStore.enqueueConfirmed()` entry point. It now fails closed without writing to the database. New admission must use `PostgresExecutionAdmissionStore.admit()`.
- Changed worker claiming to use one PostgreSQL transaction. It locks the queued owner-scoped run first, then locks that run's durable authorization, preserving the run → authorization lock order used by worker lease operations.
- A claim is accepted only when exactly one durable authorization exists, is `admitted`, is unexpired according to PostgreSQL's live clock, and matches both the persisted plan digest and SHA-256 digest of the server-stored assignments.
- Missing, revoked, expired, or digest-mismatched authorization causes the queued run to fail closed with `execution_authorization_invalid`; it is never returned to a worker.
- Heartbeat and finish now lock and revalidate the active run and its authorization in the same transaction. If authorization is missing, revoked, expired, or no longer matches the plan/assignments, the run is cancelled and its worker lease is cleared.
- Worker cancellation polling treats invalid authorization as a cancellation request. Existing worker-ID and live-lease fencing, retry caps, backoff, cancellation behavior, and the all-stages-completed success barrier remain in place.
- Production runtime composition now wires the PostgreSQL atomic admission store into the authenticated confirmation API and no longer constructs the legacy queue verifier.

## Validation added

- Unit tests cover legacy admission rejection, valid claim, missing/revoked/expired/mismatched authorization, authorization checks before heartbeat/finish, cancellation polling, and lease bounds.
- The existing actual-PostgreSQL atomic admission integration now also verifies a valid authorization can be claimed, heartbeat succeeds, revocation fences heartbeat and completion, and a queued row without authorization is failed closed.
- These tests are wired into the existing Backend Tests workflow's disposable PostgreSQL job. No persistent database was migrated.

## Locking and safety notes

- Worker claim, heartbeat, and finish acquire locks in the order run → authorization. Any future authorization revocation API must use the same order; do not implement an authorization-first revocation transaction.
- The worker remains hard-disabled in production runtime. This implementation does not activate a worker, scheduler, provider call, paid request, or GitHub write.
- The API admission transaction still only queues a run and explicitly reports that execution has not started.
- Migration 033 remains CI-only until separately reviewed and approved for a persistent database.
- PR remains Draft/unmerged. No merge or deployment was performed.

## Remaining release gates

1. Confirm exact-head Backend unit and PostgreSQL integration workflow results.
2. Resolve the existing Dependency Review GitHub API 403 without disabling or bypassing the check.
3. Complete independent review of authorization revocation, transaction lock order, API HTTP authentication/CSRF/origin coverage, storage, provider data flow, and GitHub permissions.
4. Complete remaining private artifact storage/key-management, approved repository-source context, trusted provider recovery, GitHub write approval workflow, payment provider, and Design Slide acceptance gates.
5. Review repository visibility before introducing private source material or production secrets.

This phase is an engineering hardening step, not a production release or permission to activate execution.

## CI follow-up

The first exact-head CI attempt exposed test-harness issues rather than a release validation pass: the new queue test fixture had a syntax/branch-order defect, migration catalog tests still expected 32 migrations instead of 33, and the Phase 168 characterization test still called the now-disabled legacy queue path. Those issues were corrected by updating the test fixture, adding migration 033 to catalog validation, and separating legacy challenge-store tests from the atomic admission/worker integration test. A fresh exact-head workflow run is required before this phase can be marked validated.

### Latest observed CI result and follow-up

On the earlier Phase 173 head, Backend Unit Tests passed, CodeQL passed, and the PostgreSQL steps covering HTTP confirmation, atomic admission, valid worker claim, revocation fencing, missing/expired/digest-mismatched authorization, and claim-vs-revocation concurrency passed. A later PostgreSQL stage-attempt test failed because its legacy seeded running run had no durable authorization after the new worker finish fence was introduced. The CI fixture was updated to seed a matching owner/plan/assignment-bound authorization for that completion-barrier test. The fix is on the current PR head, but it still requires a fresh exact-head PostgreSQL run. Dependency Review remains blocked by GitHub API 403.
