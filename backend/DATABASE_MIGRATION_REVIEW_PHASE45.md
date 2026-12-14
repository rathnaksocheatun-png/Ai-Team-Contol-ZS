# Phase 45 — Database Migration Review & Schema Compatibility

## Reviewed migration sequence
The repository contains the ordered proposal set 001–012:
1. Initial users, GitHub accounts, tasks, approvals, and task events.
2. Provider profile metadata.
3. Encrypted provider secret records.
4. OIDC login transactions and sessions.
5. GitHub App installation metadata.
6. GitHub installation state and account connection timestamp.
7. Execution preflight runs and task ownership composite key.
8. Execution lifecycle fields and status constraint.
9. Queue scheduling and worker heartbeat fields.
10. One-time execution confirmation challenges.
11. Free/Paid provider mode and xAI provider constraints.
12. Session-bound CSRF token hash.

## Static compatibility observations
- Provider profile store reads/writes `billing_mode`, introduced by migration 011.
- Provider IDs including `xai` are allowed by migration 011 in both profile and encrypted-secret tables.
- GitHub account store uses `installation_id`, `account_type`, `connected_at`, and `revoked_at`, supplied across migrations 001, 005, and 006.
- OIDC and session stores use the columns introduced in migration 004; the CSRF service's `csrf_token_hash` is introduced by migration 012.
- Task and execution stores rely on tables/constraints introduced in migrations 001 and 007–010.
- The migration set contains intentional `DROP CONSTRAINT` operations in migrations 008 and 011 to replace status/provider allowlists. No `DROP TABLE`, `DROP COLUMN`, `TRUNCATE`, or `DELETE FROM` statement was found in the reviewed SQL proposals.
- This is a source-level review, not a live PostgreSQL compatibility test. A staging database and backup/restore rehearsal are still required before production.

## New static audit
- `migration-catalog-audit.mjs` checks exact expected filenames 001–012, ordering, duplicates, missing/unexpected entries, malformed SQL entries, and obvious destructive SQL operations.
- It returns SHA-256 checksums for operator review.
- `postgres-migration-manager.mjs` now refuses incomplete or skipped migration sequences beginning anywhere other than 001.
- The audit is pure in-memory code and opens no database connection.

## Migration execution safety
- No migration was applied to a database in this phase.
- The existing migration manager's `status()` explicitly creates the `schema_migrations` ledger if called; it is not a read-only operation. Do not call it against a production database during a no-change review.
- `applyPending({ confirm: true })` is an explicit database mutation and must only be used after an adult/operator has reviewed backups, credentials, target environment, and the exact release artifact.
- Never run migrations automatically at application startup.
- No live database credentials were configured. No database was provisioned or contacted.
