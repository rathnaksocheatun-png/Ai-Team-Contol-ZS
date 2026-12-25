# Staging Database Backup and Recovery Runbook

## Current verified state (2026-12-25)

- Railway environment: Staging.
- Database: standalone PostgreSQL service `Postgres`.
- Attached volume: 5,000 MB; observed use during the audit: approximately 162 MB.
- Automatic volume backup schedules: none.
- Existing volume backups: none.
- Point-in-time recovery (PITR): disabled.
- The database is online. The latest read-only audit reported one connection, 96 available connections, 99.96% cache hit rate, zero deadlocks, no blocked queries, and no vacuum/freeze backlog.
- These operational metrics do not provide a recovery point. With no backups and PITR disabled, the database currently has no Railway-managed volume backup or point-in-time recovery path.

## Safety and cost gates

Railway documents both manual volume backups and automatic backup schedules as Pro features. PITR may also change the plan/cost. Do not enable a paid feature, create a paid manual backup, or change the workspace plan without explicit owner approval after confirming the exact price and billing impact in Railway.

The project's aggregate AI budget target of USD $1 is separate from Railway infrastructure billing. Do not treat it as approval for backup or plan charges.

## Before enabling a backup policy

1. Confirm the Railway plan and exact incremental/recurring cost for manual backups, schedules, and PITR.
2. Confirm the retention period, backup quota, storage impact, and who can restore.
3. Obtain explicit owner approval for the selected policy.
4. Prefer at least one automatic schedule appropriate to the required recovery point objective (RPO); document the agreed RPO/RTO instead of assuming one.
5. After enabling, list backups and schedules and verify a completed backup exists. A configured schedule alone is not proof a backup completed.
6. Record the backup ID, timestamp, size, expiry, and schedule in the operational change log. Never record credentials or secrets.

## Restore procedure

### Restore from a volume backup

1. Read the current backup inventory and select a verified backup ID for the correct Staging database/environment.
2. Confirm with the owner the exact backup timestamp and that restoring will stage a volume swap.
3. Stage the restore using the selected backup ID.
4. Inspect the staged changes before deployment. Do not accept/deploy until the owner explicitly authorizes that exact restore.
5. After authorization and deployment, verify database health, schema, critical tables, owner isolation, task/audit consistency, and application health.
6. Preserve the original volume as available in Railway; do not delete it as part of routine recovery.

### Point-in-time recovery

1. Confirm PITR is enabled and the requested timestamp is within the available archive window.
2. Restore to a **new service** in the same environment, not over the source database.
3. Verify the restored service and data in isolation before considering any application connection change.
4. Obtain explicit approval before changing application references or promoting the restored database.
5. Record the target timestamp, new service ID, validation results, and approval.

## Operational restrictions

- Staging only. This runbook does not authorize Production changes.
- Do not enable the planning worker or make live AI provider calls as part of database recovery.
- Do not expose Railway credentials, database URLs, encryption keys, or provider API keys in logs, commits, or support messages.
- Never disable TLS certificate verification to make a database connection work.
- A successful CI PostgreSQL integration test is not a backup and does not prove the deployed Staging database can be restored.
- Re-run the owner-scoped task lifecycle, approval digest, credential isolation, and aggregate-budget tests against a safe restored copy before relying on a recovery.

## Decision record

As of 2026-12-25, no backup schedule, manual backup, PITR, plan upgrade, or restore has been initiated. These actions remain gated on verified pricing and explicit owner approval.
