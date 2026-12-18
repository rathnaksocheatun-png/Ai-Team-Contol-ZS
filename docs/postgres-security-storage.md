# PostgreSQL Security Storage

This module implements the existing storage adapter contracts for sessions and OAuth transactions using PostgreSQL.

## Files

- `backend/storage/postgres-security-storage.mjs` — injected-pool adapter; it does not create or manage a database connection.
- `migrations/001_security_storage.sql` — session and OAuth transaction tables with expiry indexes.
- `tests/postgres-security-storage.test.mjs` — adapter contract tests using a fake pool; these are not live database integration tests.

## Use

Create a PostgreSQL pool in the hosting layer, then pass it to `createPostgresSecurityStorage({ pool })`. Supply `storage.sessions` to the session service and `storage.oauthTransactions` to the OAuth transaction service. The application owns pool lifecycle, TLS configuration, credentials, connection limits, and shutdown.

The adapter uses parameterized SQL and fixed allow-listed table identifiers. Session rotation and OAuth consume use a single conditional `DELETE ... RETURNING` statement, so ownership/session comparison and deletion are atomic across application instances.

## Production requirements

- Apply the migration with a separate migration role.
- Use TLS with certificate verification and a least-privilege application database role.
- Keep the connection URL in the hosting secret manager; never commit it or expose it to browser code.
- Set database connection, statement, and idle timeouts; monitor pool saturation.
- Configure scheduled cleanup for expired rows. Expiry is also enforced on reads and conditional consume.
- Protect database backups and restrict operator access; OAuth records contain short-lived PKCE verifiers.
- Enable production use only after a real PostgreSQL integration test against the selected hosting provider.

This adapter is not wired into the server yet. No database URL, password, schema, or production connection has been provisioned by this change.
