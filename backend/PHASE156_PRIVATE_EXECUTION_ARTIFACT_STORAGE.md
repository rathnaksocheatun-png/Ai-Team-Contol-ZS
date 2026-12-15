# Phase 156 — Private Encrypted Execution Artifact Storage

Status: storage contracts, encrypted adapter, and owner-scoped PostgreSQL metadata store added; exact-head CI validation pending.

- Added an encrypted private object-storage adapter with authenticated-encryption associated data bound to owner, run, stage, attempt, and artifact ID.
- The object driver must declare a private bucket and implement private put/get/delete. No public URL is accepted or returned.
- SHA-256 and byte-length integrity are checked before and after storage. The configured artifact limit is 400 KiB.
- Added migration `031_private_execution_artifacts.sql` for metadata only; binary output never enters PostgreSQL.
- Metadata has owner-only FORCE RLS, immutable records, and foreign keys to the exact run, stage attempt, and provider profile.
- Metadata insertion is permitted only while the exact run/stage/attempt lease remains active and its provider profile and billing mode match.

The migration has not been applied to any persistent database. No storage driver or encryption key provider is configured.
