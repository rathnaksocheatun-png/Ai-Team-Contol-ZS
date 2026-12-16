# Phase 238 — Require PostgreSQL TLS Certificate and Hostname Verification

## Change

The staging environment contract now requires exactly one `sslmode=verify-full` parameter in `DATABASE_URL`. It rejects missing, duplicate, or weaker SSL mode values such as `require` and `verify-ca`.

The runtime and policy test fixtures have been updated to use the strict mode. The Phase 232 safety contract is updated so the historical documentation no longer describes weaker modes as acceptable.

## Rationale

The node-postgres connection-string parser documents that SSL mode behavior depends on driver compatibility settings and warns against modes weaker than `verify-full`. Requiring the explicit strongest mode avoids future ambiguity and requires certificate-chain and hostname verification. See the node-postgres connection-string documentation: https://github.com/brianc/node-postgres/blob/master/packages/pg-connection-string/README.md

## Safety

This is configuration validation only. It does not create a database connection, change a live database, execute migrations, create cloud resources, or deploy. Production runtime configuration is not changed.
