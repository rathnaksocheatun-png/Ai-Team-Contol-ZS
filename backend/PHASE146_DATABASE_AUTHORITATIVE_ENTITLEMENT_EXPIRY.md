# Phase 146 — Database-Authoritative Subscription Expiry

- Checkout intent expiry is now evaluated by PostgreSQL `now()` while the intent row is locked, rather than by the application server clock.
- Entitlement active state returned to the user is calculated in PostgreSQL using status, start time, and expiry time. The API no longer depends on application-server clock skew.
- Refund/chargeback revocation is scoped to the exact checkout intent that sourced the currently active entitlement, preserving later unrelated purchases.
- Added unit tests for database-clock expiry and source-scoped reversal behavior.
- UTC timestamps and PostgreSQL calendar intervals remain the authority for 7 days, 1 calendar month, and 3 calendar months.
- No payment provider is configured; no payment is accepted, no migration is applied, and no production rollout occurred.