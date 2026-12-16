# Phase 237 — Real PostgreSQL Rate-Limit Concurrency Verification

## Purpose

Verify the Phase 236 shared authentication rate limiter against the disposable PostgreSQL 16 service already provisioned by GitHub Actions. Fake-pool tests alone cannot establish PostgreSQL locking and upsert behavior under concurrent connections.

## Integration coverage

- 48 concurrent requests race through independent pool connections; exactly the configured seven requests must be admitted.
- The database row must contain the final count of 48 for that fixed window.
- Login and callback use independent policy buckets.
- Distinct client identities receive independent buckets.
- The database stores the HMAC digest, not the raw synthetic identity.
- Expired rows are removed through the bounded cleanup CTE.

## Safety controls

The integration script refuses to run unless `PGHOST=127.0.0.1` and `PGDATABASE=ai_team_ci`. CI creates a disposable PostgreSQL 16 service, applies the migration catalog to it, and destroys the service after the job. The script uses synthetic identities and a one-run HMAC key.

No Staging or Production database is accepted by the script. No cloud resource, secret, merge, or deployment is touched.

## Verification

This test proves the limiter's SQL behavior on disposable PostgreSQL. It does not verify Railway's trusted client-IP header behavior; runtime integration remains blocked until that ingress boundary is independently validated.
