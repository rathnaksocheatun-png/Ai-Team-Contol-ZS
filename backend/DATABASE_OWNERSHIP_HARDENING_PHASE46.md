# Phase 46 — Database Ownership Constraints & Integrity Hardening

## Change
Migration 013 adds composite foreign keys to enforce that:
- a task's GitHub account belongs to the same user as the task;
- a task approval references a task and GitHub account owned by the approval user;
- an execution run's GitHub account belongs to the same user as the run.

The migration first checks existing rows and raises a clear exception if any ownership mismatch exists. It does not silently rewrite, delete, or reassign records. A unique (id,user_id) key is added to github_accounts as the referenced composite key.

## Operational notes
- Existing installations must back up and inspect data before applying this migration.
- The preflight check and DDL run within the migration manager's transaction; any raised exception rolls the migration back.
- Additional composite indexes support owner-scoped joins and foreign-key checks.
- This migration does not resolve the separate provider_profiles.secret_ref TEXT versus encrypted_provider_secrets.secret_ref UUID compatibility finding. That requires a dedicated design decision and migration.
- SQL has not been executed against any database in this phase.

## Release boundary
No live database, credentials, provider API calls, paid services, worker execution, merge, or deployment were used. PR #38 remains open and draft.
