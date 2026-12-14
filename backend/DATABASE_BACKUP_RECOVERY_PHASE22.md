# Phase 22 — PostgreSQL migration controls, backup and recovery

## Migration manager
`postgres-migration-manager.mjs` provides:
- A PostgreSQL advisory lock to prevent concurrent migration runners.
- A `schema_migrations` ledger with SHA-256 checksums.
- A read-only `status()` operation reporting pending, drifted, and unknown migrations.
- An explicit `applyPending({ confirm: true })` operation. There is no automatic startup migration.
- One transaction per migration; on failure the current migration is rolled back and later migrations stop.
- Refusal to continue when a previously applied migration has changed or the database contains unknown migration records.

The caller supplies an ordered catalog of the reviewed SQL files. Never edit an already-applied migration; add a new numbered migration instead. Review the SQL and take a verified backup before applying it. The migration manager does not provision a database or backup service.

## Required migration catalog
1. `001_initial_schema.sql`
2. `002_provider_profiles.sql`
3. `003_encrypted_provider_secrets.sql`
4. `004_oidc_login_sessions.sql`

## Backup and recovery runbook
1. Use the database provider's supported encrypted backup / point-in-time recovery feature. Keep backups in a separate access-controlled account or project.
2. Set retention according to the service's recovery objectives and applicable privacy requirements. Restrict restore permissions to designated maintainers.
3. Before every schema migration, capture a backup and verify the backup job completed. A backup that has not been restore-tested is not a proven recovery point.
4. Periodically restore a backup into an isolated staging database; validate schema version, row counts, login/session behavior, and encrypted-secret decryptability using the correct separately managed key.
5. Keep `VAULT_MASTER_KEY` outside PostgreSQL and source control. Losing it can make encrypted provider credentials unrecoverable. Do not rotate it without a tested re-encryption/key-version plan.
6. Document recovery-point objective, recovery-time objective, incident owner, and escalation contacts before production launch.
7. Never test restore procedures against production data in place; use an isolated environment and protect any personal data copied into it.

## Scope and safety
This phase adds migration tooling and operational guidance only. It does not run migrations, create cloud databases, configure backups, store credentials, enable provider API usage, merge PRs, or deploy. Use a reviewed staging environment first and require human approval for every production migration and deployment.
