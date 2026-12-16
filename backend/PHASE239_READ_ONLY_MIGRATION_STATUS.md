# Phase 239 — Make Migration Status Strictly Read-Only

## Change

The migration manager's `status()` method no longer runs `CREATE TABLE IF NOT EXISTS`. It checks for the migration ledger with PostgreSQL's read-only `to_regclass` lookup. If the ledger is absent, it reports the full catalog as pending and returns `metadataTableExists: false`.

Only `applyPending({ confirm: true })` may create the ledger or execute migration SQL. Its explicit confirmation requirement, advisory lock, transactional application, checksum-drift checks, and unknown-migration rejection remain intact.

## Security and operational rationale

A status or preflight operation must not mutate a database merely to inspect it. This keeps read-only diagnostics safe before any Staging database has been provisioned and prevents a status check from creating schema state.

## Verification

Regression tests cover both an absent ledger and an existing ledger. They assert that `status()` issues no `CREATE TABLE` statement and does not change the migration catalog. Apply behavior remains covered separately and still requires explicit confirmation.

No live database was contacted, no migration was executed, and no deployment or merge was performed.
