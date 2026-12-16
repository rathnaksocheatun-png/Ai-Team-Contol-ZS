# Phase 295 — Bind GitHub approvals to owner-scoped Build tasks

## Implemented

- Migration 038 adds task references to GitHub approval challenges and approval grants.
- Composite foreign keys bind both records to the same owner as the Build task.
- A partial unique index permits at most one active approved GitHub grant per task, while allowing a new grant after a prior one is revoked, expired, or consumed while preserving compatibility with any historical unbound rows.
- The trusted review contract now requires a valid task UUID; the read-only base verifier returns that task ID from the server-side stored plan.
- Challenge creation locks and verifies the active owner account and the exact task/account/repository relationship.
- Confirmation re-locks and re-checks the account and task before creating the grant, writes task identity into the audit event, and consumes the challenge with a task-bound conditional update in one transaction.
- Task deletion cascades its associated challenges and approval grants.
- Unit and disposable PostgreSQL integration tests cover task binding, mismatch rejection, owner isolation, replay, expiry, and revocation.

## Compatibility

The migration keeps the new task_id columns nullable so existing historical records do not make the migration fail. The explicit confirmation store requires task IDs for all newly created challenges and grants. Legacy direct approval creation remains disabled.

## Safety

- No production runtime wiring or production database migration.
- No GitHub write adapters, branch creation, commits, pull requests, workers, merge, or deployment.
- Disposable PostgreSQL CI only; all PRs remain Draft.
