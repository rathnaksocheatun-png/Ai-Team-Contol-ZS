# Phase 201 — Owner Policy & Security Readiness

## Purpose and status

This document converts the unresolved findings from Phases 197–200 into an explicit decision register and a release-readiness checklist. It is a planning artifact only.

- No runtime behavior, database schema, retention job, provider permission, or deployment is changed by this phase.
- Recommendations below are proposed defaults for accountable owners to review; they are not approvals or legal advice.
- All implementation PRs remain Draft until the required human reviews and owner decisions are recorded.
- CI success is evidence about tested code paths, not a production-readiness certification.

## Current verified baseline

The reviewed approval lifecycle has these properties:

- Approval creation binds the owner, GitHub account, repository, base reference/hash, plan/manifest digests, exact scopes, and a bounded TTL (at most 15 minutes).
- Consumption is owner-scoped and single-use; expiry is materialized on a consume attempt with an expiry event in the same transaction.
- Revocation is owner-scoped and currently accepts approved, consumed, and expired records. A consumed timestamp can remain when status changes to revoked.
- Approval/event rows cascade with owner/approval deletion. The event table is therefore an operational lifecycle log, not an immutable compliance ledger.
- No background expiry sweep, retention/archive policy, legal-hold mechanism, or production activation is established by the reviewed work.
- HTTP approval routes are tested for origin/Fetch Metadata checks, secure transport, authenticated identity, CSRF protection on mutations, rate limiting/fail-closed behavior, malformed JSON handling, and unavailable behavior when the API is not injected.

These statements describe the reviewed implementation, not a policy commitment.

## Owner decision register

Each decision must be recorded by the accountable product, privacy/legal, and operations owners as applicable. Do not implement a policy-dependent migration or worker until the decision is approved.

### D1 — Audit event retention and deletion

**Observed gap:** There is no approved retention duration or archival/deletion policy. Cascading deletion means events can be deleted with their parent records.

**Options to evaluate:**
1. Operational-only retention with a documented short period and deletion schedule.
2. Longer retention in a separately controlled append-only archive, with access controls and a defined deletion process.
3. A hybrid policy separating operational rows from security/audit evidence.

**Proposed engineering default (not an approval):** Keep the current operational log semantics until owners select a retention period and lawful basis. If longer-lived evidence is required, design a separately governed archive rather than describing the current cascading table as immutable.

**Required record:** retention period, start point, deletion trigger, archive destination (if any), access roles, backup expiry, and accountable owner.

### D2 — Legal hold and deletion exceptions

**Observed gap:** No legal-hold or deletion-exception mechanism is implemented.

**Options to evaluate:** No hold support; a controlled hold marker with audited access and release; or a separately governed archive process.

**Proposed engineering default (not an approval):** Do not invent a legal hold or bypass existing deletion behavior. Obtain privacy/legal direction before designing exceptions, and ensure any hold/release operation is itself access-controlled and audited.

**Required record:** who may place/release a hold, scope, review cadence, release criteria, and interaction with user deletion requests.

### D3 — Revoke-after-consume semantics

**Observed gap:** The store currently permits changing consumed approvals to revoked while retaining the consumed timestamp.

**Options to evaluate:**
1. Disallow revoke after consumption; preserve consumed as terminal.
2. Allow a separate administrative cancellation/revocation marker while preserving consumed as the historical outcome.
3. Keep the current status transition, but formally define it as preventing future use only.

**Proposed engineering default (not an approval):** Treat consumption as evidence that the one-time authorization was used. A later revocation must never imply that an already-executed external GitHub action was undone. Prefer a separate post-consumption cancellation/revocation event or field over rewriting the historical consumed outcome.

**Required record:** allowed transitions, meaning of each event, API response semantics, and how already-started/executed external actions are represented.

### D4 — Timestamp semantics

**Observed gap:** Cross-field timestamp relationships are not fully constrained.

**Proposed engineering default (not an approval):**
- Store and compare timestamps in UTC.
- Treat created/consumed/revoked/expired timestamps as immutable event facts once written.
- Define whether event time is application-observed time or database commit time.
- Require status/timestamp invariants to match the approved transition model.
- Avoid silently clearing historical timestamps during later transitions.

**Required record:** authoritative clock, precision, allowed ordering, behavior for clock skew, and exact database constraints.

### D5 — Expiry maintenance

**Observed gap:** Expiry is materialized when a consume attempt observes it; no background sweep exists.

**Options to evaluate:** Lazy materialization only; periodic sweep; or both.

**Proposed engineering default (not an approval):** Keep lazy expiry as the correctness mechanism. Add a periodic sweep only if operational reporting, storage growth, or cleanup latency requires it. Any sweep must be idempotent, owner-safe, bounded, observable, and write exactly one expiry event per transition.

**Required record:** operational need, cadence, batch size, retry policy, alerting, and authorization to activate a worker/scheduler.

### D6 — Database invariants and migration

**Observed gap:** The current schema has basic status/timestamp checks but does not encode every policy-dependent cross-field rule.

**Proposed engineering default (not an approval):** Do not tighten constraints until D3 and D4 are approved. Then add migration tests for every allowed and forbidden transition, including historical rows and rollback/forward-compatibility behavior.

**Required record:** approved state machine, constraints, treatment of legacy rows, migration owner, and rollback plan.

## Source validation baseline (2026-12-16)

The source/runtime validation baseline recorded below was PR head `32f95ffa98f6f99b77bb53afe991afacf0c542a0`, based on `ba99194b74f8b958277abdb8d355461e755b6411`. These are historical exact-head results for that source-validation commit, not the latest documentation-only PR head:

| Workflow | Run ID | Job conclusion |
|---|---:|---|
| Backend Tests | `49894417771` | `test`: success; `postgres-integration`: success |
| CodeQL Security Analysis | `49894417338` | `Analyze JavaScript and TypeScript`: success |
| Dependency Review | `49894417244` | `Review dependency changes`: success |

The PostgreSQL integration job applied every migration to disposable PostgreSQL and completed the owner/approval/checkpoint/outbox, HTTP confirmation, atomic authorization, entitlement, worker-fence, queue, outbox, approval single-use/expiry/revoke-race, lease, provider-failure, and row-level-privacy checks. CodeQL completed successfully. Dependency Review reported no high-or-higher vulnerable packages and no denied packages in the reviewed dependency changes; this does not prove complete repository manifest or transitive-dependency inventory coverage.

These runs validate the source-validation commit in pull-request CI. They do not validate a future release commit, replace independent alert/security review, or satisfy owner policy and production release gates.

## Documentation follow-up validation (2026-12-17)

The subsequent documentation-only commit `6906d9c3a6e73f15b2cd651218a696ce6b2c04d7` also completed all three required pull-request workflows successfully:

| Workflow | Run ID | Conclusion |
|---|---:|---|
| Backend Tests (unit + disposable PostgreSQL integration) | `49960294316` | success |
| CodeQL Security Analysis | `49960294306` | success |
| Dependency Review | `49960294288` | success |

This follow-up changed documentation only; it did not change runtime code or schema. Its successful CI run is not a substitute for the independent review and owner decisions listed below.

The repository tree contains one dependency manifest, `backend/package.json`. It declares no npm dependencies or lockfile. This inventory observation is limited to the inspected repository tree and does not establish coverage for externally supplied, generated, or deployment-time dependencies.

## Security and release-readiness checklist

### Source and CI evidence

**Recorded CI evidence:** The source-validation commit and the subsequent documentation-only commit each have successful exact-head workflow evidence recorded above. The following checks are confirmed:

- [x] Backend unit tests and disposable-PostgreSQL integration tests passed.
- [x] CodeQL workflow completed successfully.
- [x] Dependency Review workflow completed successfully for reviewed dependency changes.
- [ ] Re-run all required workflows on the exact proposed release commit.
- [ ] Independently review CodeQL alerts and findings.
- [ ] Verify Dependency Review inventories the repository's supported dependency manifests and transitive dependencies; a successful diff review is not proof of full manifest coverage.

### Human security review
- [ ] Independent reviewer inspects the full PR chain and migration diffs.
- [ ] Verify owner identity comes only from trusted authentication, never request-body ownership fields.
- [ ] Verify cross-owner reads, revokes, and consumes fail without information leakage.
- [ ] Verify single-use consumption and revoke/consume races against disposable PostgreSQL.
- [ ] Verify origin, Fetch Metadata, CSRF, secure transport, bounded body parsing, and fail-closed rate limiting in the actual deployment adapter.
- [ ] Review logging for secrets, tokens, account identifiers, and unnecessary personal data.
- [ ] Review dependency inventory and transitive dependency coverage.

### Production environment gates
- [ ] Production authentication and authorization wiring independently reviewed.
- [ ] Migration reviewed and separately approved before application to persistent data.
- [ ] GitHub App/token permissions are least-privilege and independently verified.
- [ ] Provider writes remain disabled until a separately approved, tested execution design exists.
- [ ] Worker/scheduler remains disabled until its policy, idempotency, monitoring, and rollback are approved.
- [ ] Deployment configuration, secrets handling, backups, restore, alerting, and incident response are reviewed.
- [ ] Explicit release approval recorded by the accountable owner.

## Stop conditions

Do not merge, deploy, apply persistent migrations, activate workers/schedulers, or enable GitHub provider writes solely because CI passes. Stop release progression if:

- Any owner decision D1–D6 is unresolved but required by the proposed behavior.
- Dependency Review cannot demonstrate manifest coverage.
- Independent human security review is incomplete.
- Production authentication, provider permissions, migration safety, or rollback has not been verified.
- The exact release commit differs from the commit whose CI evidence is recorded.

## Completion criteria for Phase 201

Phase 201 documentation is complete when the decision register, proposed defaults, security checklist, and stop conditions are recorded. The overall project is **not** production-ready until the owner decisions, independent review, and release gates above are completed and evidenced.

## Change control

This phase intentionally creates documentation only. Any subsequent code or schema work must reference the approved decisions and be proposed in a separate Draft PR with exact-head CI evidence.
