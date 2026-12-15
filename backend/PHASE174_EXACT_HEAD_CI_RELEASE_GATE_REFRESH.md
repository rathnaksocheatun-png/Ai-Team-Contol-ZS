# Phase 174 — Exact-Head CI and Release Gate Refresh

Status: exact-head automated validation passed for backend tests, PostgreSQL integration, and CodeQL. Release remains NO-GO because Dependency Review is blocked by GitHub HTTP 403 and multiple production gates remain unverified or unimplemented.

## Exact-head evidence

PR #38 head at review time: `39e5ca14359d90eb91e66759106b792475f97f58`.

- Backend Tests workflow: completed successfully.
  - Backend Unit Tests job: success.
  - PostgreSQL Integration job: success.
  - The PostgreSQL job applied every migration to its disposable PostgreSQL 16 service and passed seed/constraint verification, HTTP confirmation + atomic admission + worker authorization tests, confirmation replay/owner binding, outbox delivery race, stage/cancel race, attempt/heartbeat/concurrent claim/lease reclaim, provider failure-boundary tests, and Train AI RLS privacy tests.
- CodeQL Security Analysis workflow: completed successfully.
- Dependency Review workflow: failed. The job log reports `Forbidden` for GitHub's dependency review API endpoint. This is not a clean dependency review and must remain a blocking failure until repository owner resolves the API/repository access issue and reruns the check.
- PR #38 remains Open, Draft, and unmerged.

## Updated execution authorization gate

The original Phase 166 register described durable atomic admission as not yet implemented. That item is superseded by Phases 169–173 and the exact-head PostgreSQL success above:

- Migration 033 adds owner-bound durable execution authorization and admission outbox records.
- Authenticated confirmation API uses atomic admission; it does not treat a challenge confirmation alone as permission to run.
- Admission transaction binds owner, run, plan digest, server-stored assignment digest, one-time challenge, active Build entitlement, queued transition, durable authorization, and outbox.
- Legacy `enqueueConfirmed()` fails closed.
- Worker claim, heartbeat, and finish validate the admitted, unexpired authorization and matching plan/assignment digests.
- Claim/revocation concurrency uses the documented run → authorization lock order.
- HTTP integration rejects wrong Origin and invalid CSRF and asserts concurrent confirmation produces one accepted admission and one conflict.
- These tests passed in the exact-head PostgreSQL integration job.

This is an engineering implementation and CI evidence only. It does not approve enabling the worker or applying migration 033 to a persistent database.

## Current hard gates

1. **Dependency Review:** unresolved HTTP 403. Repository owner must inspect dependency graph availability, repository security configuration, and the GitHub App/token authorization for the dependency review endpoint. Do not bypass or weaken the check.
2. **Repository confidentiality:** repository metadata reports the repository is public. Owner must decide whether to make it private before private source, user data, or production secrets are introduced. No visibility change made.
3. **Private execution artifacts:** production private object storage, managed envelope-key service, owner isolation, integrity/deletion tests, and durable orphan cleanup still require implementation and independent verification.
4. **Approved source context:** explicit approval, bounded repository file selection, secret exclusion, data minimization, and provider data-flow review remain required.
5. **Provider recovery and cost controls:** trusted same-billing-mode fallback, provider health probes, spending limits, and credential handling need review. No live provider calls or paid usage permitted.
6. **GitHub write workflow:** narrowly scoped approval-bound branch/edit/test/PR workflow requires separate security review. Merge and deployment remain human-only.
7. **Payments:** provider, signed webhook verification, entitlement reconciliation, refunds, and chargebacks remain incomplete. No payments accepted.
8. **Design Slide:** private upload, processing, content-preservation validation, and export acceptance remain incomplete.
9. **Independent security review:** authentication/session/CSRF, owner isolation, storage, provider data flow, authorization revocation, worker supervision, billing, and GitHub permissions still require independent review.
10. **Persistent schema rollout:** Migration 033 has only been applied to disposable CI PostgreSQL. Production migration requires a separately approved rollout plan, backup/restore verification, and human authorization.
11. **Worker activation:** production runtime explicitly creates the worker with `enabled: false`. Do not enable worker or scheduler in this phase.

## No-go invariants

- No worker/scheduler activation.
- No live AI provider requests or paid usage.
- No GitHub writes performed by the assistant.
- No persistent database migration.
- No merge or deployment.
- No security check bypass.
- No secrets committed to source, PR text, or logs.

## Exit criteria

Phase 174 is complete as a CI and release-gate evidence refresh. The product is not production-ready. Release approval requires closure and independent evidence for every hard gate above, followed by explicit owner approval. PR #38 must remain Draft/unmerged until then.
