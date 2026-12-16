# Phase 293 — Server-side canonical GitHub change-plan persistence

## Implemented

- Migration 037 adds an owner-bound, task-bound immutable canonical GitHub change-plan record.
- The record binds the selected GitHub account, immutable repository ID and full name, base ref, immutable base commit SHA, plan digest, manifest digest, and canonical plan payload.
- The payload stores only bounded file metadata and SHA-256 content digests; it does not store source files or proposed file bytes.
- Database composite foreign keys enforce that the task and selected GitHub account belong to the same owner.
- A database trigger rejects updates. A task deletion can still cascade its dependent record.
- The persistence adapter locks the owner-scoped task and active GitHub account, independently rebuilds canonical JSON and recomputes both SHA-256 digests, and rejects mismatches.
- A task can have one immutable plan. Repeating the exact plan is idempotent; replacing it with a different plan is rejected.
- Reads are owner-scoped and re-verify the stored canonical payload and duplicated database binding fields.

## Trust boundary

This is a persistence and integrity foundation, not a production approval verifier. It does not establish that a GitHub base SHA is current or that the file metadata was fetched from GitHub. A future trusted resolver must obtain the base commit and file existence/content digests from an authenticated, read-only GitHub source adapter and bind that verified snapshot before this store is called. Browser-supplied plan fields alone are not trusted.

## Safety

- Dry-run planning only. No GitHub API writes, branch creation, file writes, commits, pull requests, providers, workers, merge, or deployment.
- No production database migration is applied. Migration 037 is exercised only by disposable PostgreSQL CI.
- Production runtime and the approval confirmation API remain unwired.
- Draft PR only; no merge or deployment.
