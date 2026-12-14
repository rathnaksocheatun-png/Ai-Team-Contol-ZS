# Phase 45 — Database Migration Review & Schema Compatibility

## Scope and method
This phase performs a source-only review of the twelve checked-in SQL migrations and adds a deterministic catalog test. It does not connect to PostgreSQL, create a database, run SQL, alter user data, or apply any migration.

## Catalog result
- The repository contains migrations 001 through 012.
- Filenames sort into a contiguous numeric sequence with no duplicate versions or gaps.
- Static predecessor checks cover the objects used by migrations 005–012.
- The catalog review reports deterministic SHA-256 checksums and flags obvious destructive SQL such as DROP TABLE/COLUMN, TRUNCATE, and DELETE FROM for manual review.
- The test verifies filenames, ordering, and selected predecessor object declarations. It is not a SQL parser and does not prove that PostgreSQL will accept every statement.

## Review findings requiring attention before production
1. **Ownership relation for GitHub accounts:** `tasks.github_account_id` and `task_execution_runs.github_account_id` reference `github_accounts(id)`, but the schema does not declare a composite foreign key tying those account rows to the same `user_id`. Application-level ownership checks exist; consider adding a database-level composite ownership constraint in a separately reviewed migration.
2. **Execution-run account ownership:** migration 007 adds `(task_id,user_id)` ownership for the task relation, while `github_account_id` remains a single-column foreign key. Review whether the selected account must be constrained to the same user at the database layer.
3. **Provider secret reference type:** migration 002 stores `provider_profiles.secret_ref` as `TEXT`; migration 003 uses `UUID` for `encrypted_provider_secrets.secret_ref`. The application currently treats the reference as opaque metadata. Before production, standardize the type or document and test the deliberate conversion boundary; do not add a foreign key without checking existing adapter behavior and deletion semantics.
4. **Migration status side effect:** `createPostgresMigrationManager().status()` calls `ensureTable()`, which creates `schema_migrations` if absent. Therefore it is not a strictly read-only status check on a fresh database. Production operators should know that even status inspection can create this metadata table; a future change should separate a no-write preflight from migration-table initialization.
5. **Operational safeguards:** migration application requires explicit `confirm: true`, uses an advisory lock and per-migration transactions, and blocks unknown versions/checksum drift. These controls do not replace backup verification, staging rehearsal, least-privilege database roles, maintenance planning, and an approved rollback/recovery procedure.

## Migration-specific notes
- Migration 005 adds a partial unique index for active GitHub installation IDs. Confirm that one active installation is intentionally associated with only one local account.
- Migration 008 expands execution statuses and adds bounded attempt metadata. The worker remains disabled; these columns do not activate processing.
- Migration 011 leaves existing provider profiles at `unknown` billing mode until their owners classify them.
- Migration 012 adds a nullable session CSRF hash. Existing sessions must obtain a token through the authenticated CSRF bootstrap route.

## Release boundary
- No PostgreSQL instance was contacted.
- No SQL migration was executed or applied.
- No credentials, paid services, provider API calls, merge, or deployment were used.
- The AI Worker remains disabled.
- PR #38 remains open and draft pending human review. Any future production migration requires separate adult/operator review and explicit authorization.
