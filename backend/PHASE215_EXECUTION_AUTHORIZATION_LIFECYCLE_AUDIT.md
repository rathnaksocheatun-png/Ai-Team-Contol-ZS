# Phase 215 — execution authorization lifecycle audit

## Scope

Review the task confirmation, atomic queue admission, durable authorization, worker claim/heartbeat/finish fences, and production worker activation defaults. Documentation-only; no runtime behavior is changed.

## Verified lifecycle

1. A confirmation challenge is issued only for an owner-scoped run in `awaiting_execution_confirmation`, and its expiry cannot exceed the run expiry.
2. The challenge is random and only its SHA-256 digest is persisted. It is bound to the owner, run, plan digest, and assignment digest.
3. Confirmation requires both explicit acknowledgements: no provider calls and no GitHub writes.
4. Atomic admission locks the owner-scoped run, then the exact challenge, then the Build entitlement. It revalidates run state, expiry, plan digest, assignment digest, and active entitlement inside the same PostgreSQL transaction.
5. The transaction consumes the one-time challenge, creates a durable authorization, transitions the run to queued, and writes the admission outbox event before commit.
6. Queue claim, heartbeat, cancellation checks, and finish revalidate the admitted authorization against the run's plan and assignment digests and authorization expiry.
7. Legacy queue admission is explicitly disabled. The production runtime constructs the execution worker with `enabled: false`; worker status is manual-only.

## Database integration evidence

The repository's PostgreSQL integration workflow applies all migrations to a disposable PostgreSQL instance and exercises HTTP confirmation, atomic authorization, entitlement checks, worker fences, queue transitions, outbox behavior, confirmation replay/owner binding, GitHub approval single-use/expiry/revoke races, outbox delivery races, and cancellation/lease races.

Phase 214's exact-head CI completed successfully, including PostgreSQL integration and unit tests. These tests validate the repository implementation against disposable CI infrastructure, not a production database or production credentials.

## Boundaries and residual review

- Confirmation/admission is not equivalent to GitHub write approval. GitHub write approval is a separate, owner/account/repository/base-SHA/plan/manifest-bound one-time gate.
- The GitHub write gate still reports `githubWritesEnabled: false` and `providerCallsEnabled: false`; it is preflight-only and is not connected to a live write adapter.
- The worker remains disabled by default. Do not activate it as part of this audit.
- If a future phase enables a worker, require an explicit, reviewed activation change and a separate approval of provider-call and GitHub-write execution boundaries. Preserve user-controlled merge and deployment.
- Recheck cancellation/admission and authorization-expiry races against actual production database semantics before any activation.
- Do not infer that a queued run has started or that an AI provider was called.

## Safety

- Documentation-only audit.
- No provider calls, paid usage, GitHub repository writes, live database migration, worker activation, merge, or deployment.
- Keep this pull request Draft pending human review.
