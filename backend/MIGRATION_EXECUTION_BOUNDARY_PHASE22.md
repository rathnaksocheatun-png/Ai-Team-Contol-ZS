# Phase 22 migration catalog and execution boundary

The migration runner accepts SQL text supplied by the deployment/operator layer and never scans arbitrary paths or executes files automatically. The four committed SQL files must be reviewed in sequence. For production, the operator should load these exact files from the checked-out release artifact, build the catalog in version order, inspect `status()`, take and verify a backup, and only then call `applyPending({ confirm: true })` in a controlled maintenance window.

The migration manager creates only its own `schema_migrations` ledger automatically when `status()` or `applyPending()` is explicitly invoked. It does not run from `createProductionRuntime()` or application startup.


## Phase 45 clarification
`status()` creates the `schema_migrations` ledger if absent and is therefore not a read-only database operation. For a no-change review, use the pure in-memory `auditMigrationCatalog()` function. The migration manager rejects incomplete catalogs and skipped version numbers. See `DATABASE_MIGRATION_REVIEW_PHASE45.md`.
