# Phase 47 — Provider Secret Reference Integrity & Vault Compatibility

## Findings
- Provider profile metadata declared `secret_ref` as TEXT while encrypted vault storage declared it UUID.
- The vault creates references with Node.js `randomUUID()`; PostgreSQL storage validates UUID references.
- The profile store previously accepted arbitrary non-empty strings, allowing a mismatch that would fail when the database column is converted to UUID.
- Both tables already carry owner and provider identifiers, and the credential service writes the encrypted secret before saving the profile.

## Changes
- Migration 014 preflights every existing profile reference and aborts if a reference is not a UUID, is missing from encrypted storage, or belongs to a different user/provider.
- Migration 014 converts profile `secret_ref` to UUID and adds a composite foreign key to the encrypted secret row using `secret_ref,user_id,provider_id`.
- Deleting an encrypted secret cascades to its dependent profile, matching the credential service's remove sequence. Replacing a credential first updates the profile reference, then removes the old unreferenced secret.
- PostgreSQL profile storage now rejects non-UUID secret references before database access.
- Migration catalog review and audit expectations include migration 014.

## Safety boundary
- Static code and mock tests only. No database connection or migration execution.
- No API credentials were requested, read, or used. No provider API calls or billing.
- No production configuration, merge, or deployment.
- Worker remains disabled.

## Operator review before any future migration
- Take and verify a recoverable database backup.
- Rehearse migrations 013 and 014 against a staging copy.
- Confirm the preflight passes without changing data.
- Use a least-privilege migration role and documented rollback/recovery plan.
