# Phase 200 — Final Integration Review

## Review scope

This review covers the approval lifecycle implementation chain and the separate policy-review stream:

- PR #46 — Phase 196 CI and migration-catalog regression repair; reviewed head `fb605c2895f7236efe38a5249069ee8f71b052eb`.
- PR #47 — Phase 197 approval expiry lifecycle; reviewed head `586b22d0082460b08798e8b2799cb7cda8287fc0`.
- PR #48 — Phase 199 audit idempotency and owner isolation; reconciled head `99749553d546b1e3bb1f141f50f5fa49f38e7ac2`.
- PR #152 — Phase 198 approval audit retention and lifecycle policy review; documentation-only head `5d2bb9d6469ce834bb6eab59a509c33d076e27c1`.
- PR #155 — Phase 199 approval state-transition matrix review; documentation-only head `2518e39769b82916a331aba54545c6e42b04940e`.

PR #152 and #155 form a separate documentation-only review stream. Their conclusions are summarized below; they do not change runtime code or schema.

## Verified CI evidence

Report workflow runs and jobs separately. Do not describe the combined workflow/job count as five checks.

| Pull request / head | Workflow runs | Jobs | Evidence |
| --- | ---: | ---: | --- |
| #46 / `fb605c2895f7236efe38a5249069ee8f71b052eb` | 3 successful | 4 successful | Backend Tests (test + postgres-integration), CodeQL, Dependency Review |
| #47 / `586b22d0082460b08798e8b2799cb7cda8287fc0` | 3 successful | 4 successful | Backend Tests (test + postgres-integration), CodeQL, Dependency Review |
| #48 / `99749553d546b1e3bb1f141f50f5fa49f38e7ac2` | 3 successful | 4 successful | Backend Tests (test + postgres-integration), CodeQL, Dependency Review; run IDs 49880776360, 49880776682, 49880776737 |
| #49 / `8ca346175b087e77ecd024eca3d5525a4722ca8c` | 3 successful | 4 successful | Backend Tests (test + postgres-integration), CodeQL, Dependency Review; run IDs 49891875914, 49891876067, 49891875933 |
| #152 / `5d2bb9d6469ce834bb6eab59a509c33d076e27c1` | 3 successful | 4 successful | Documentation-only PR CI |
| #155 / `2518e39769b82916a331aba54545c6e42b04940e` | 3 successful | 4 successful | Documentation-only PR CI |

The Phase 196 Dependency Review log reported `Scanned Files: None`. Although the workflow completed successfully and reported no high-severity vulnerable packages or denied packages in the reviewed changes, this does not prove that dependency manifests were inventoried. Treat dependency-scan coverage as an unresolved limitation.

## Approval lifecycle implementation findings

- Expired approvals are transitioned from `approved` to `expired` when a consume attempt observes expiry, with the state change and expiry event committed in one transaction.
- HTTP integration tests on PR #49 verify approval-route exact-origin and Fetch Metadata checks, secure-transport enforcement, authenticated identity requirement, CSRF rejection for mutations, rate limiting (including fail-closed behavior when the limiter is absent), bounded JSON parsing, malformed-body rejection, and disabled behavior when the API is not injected.
- Concurrent single-use consumption and revoke/consume races are covered by disposable-PostgreSQL integration tests.
- Repeated revocation is expected to return false on the second call and create exactly one revoke event.
- A foreign owner must not revoke another owner's approval or create a revoke event.
- The integration assertion retains the strict relationship between the consume result and the committed consumption event: `consumed_events === (consumed ? 1 : 0)`. The redundant upper-bound assertion has been removed from the Phase 200 branch.

## Policy review conclusions from PR #152

- Approval and event rows have owner/time indexing but no explicit retention or archival policy.
- Cascading deletion from the owning user and approval means the event table is an operational lifecycle log, not an immutable compliance ledger.
- No retention duration, legal hold, archival destination, or deletion exception has been selected.
- Any policy must be approved by the accountable product, privacy, and operations owners before a production design is chosen.

## State-transition review conclusions from PR #155

- The observed store allows revocation from approved, consumed, or expired states; a consumed timestamp may remain when the state becomes revoked.
- Expiry is materialized on an attempted consume; no background expiry sweep is implemented in the reviewed path.
- The meaning of revoke-after-consume, timestamp semantics, stricter database invariants, expiry maintenance, and API/event behavior remain owner decisions.
- These observations describe current implementation behavior; they are not product, legal, or compliance policy.

## Branch integration and review status

- PR #46 is the base for PR #47.
- PR #48 has been reconciled onto the current PR #47 head. Its additional idempotency and owner-isolation assertions are preserved, and the strict consume/audit assertion is restored.
- PR #49 is based on the reconciled PR #48 branch.
- PR #152 and #155 remain a separate documentation-only review chain; their findings are recorded here but their branches are not merged into the runtime implementation chain.

## Release gates and safety boundary

CI success verifies only the tested code paths and disposable CI database. It does not certify production credentials, provider permissions, deployment configuration, production database state, or live GitHub write behavior.

Before production consideration, require:

1. Exact-head CI success is verified for PR #49 head `8ca346175b087e77ecd024eca3d5525a4722ca8c`: Backend Tests run `49891875914` (unit + disposable-PostgreSQL jobs), CodeQL run `49891876067`, and Dependency Review run `49891875933`; all 3 workflows and 4 jobs completed successfully.
2. Independent human review of the complete diffs and dependency-scan coverage.
3. Explicit owner decisions for retention/deletion, legal hold, revoke-after-consume, timestamp semantics, expiry maintenance, and database invariants.
4. Separate authorization for any persistent migration, GitHub provider write, worker/scheduler activation, merge, or deployment.

No production migration, deployment, provider write, worker activation, or scheduler activation is performed by this review. All related pull requests must remain Draft until independently reviewed and explicitly approved. This document does not declare the system production-ready.
