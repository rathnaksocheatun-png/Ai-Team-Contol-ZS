# Phase 48 — Provider Credential Lifecycle & Cleanup Safety

## Changes
- Credential add/replace failures attempt compensating deletion without returning credential values or secret references.
- If cleanup fails, the service can enqueue a minimal retry record containing owner ID, opaque secret reference, reason, and timestamps only.
- Replacing a credential preserves the newly saved profile and queues cleanup of the old encrypted record if deletion fails.
- Removing a profile disables it first. If vault cleanup is unavailable, the disabled profile remains and cleanup is queued for a later retry.
- Added a PostgreSQL cleanup queue adapter with bounded list size, allow-listed reason/error codes, retry scheduling, and explicit completion.
- Migration 015 creates the cleanup-job table; it contains no credential payloads.
- Cleanup queue processing is not activated. No background worker is enabled in this phase.

## Operational boundary
- Tests use local fakes only. No database connection, provider API call, API key, billing, or network provider execution.
- Migration 015 is not applied to any database.
- Before any future cleanup worker is enabled, it must re-check owner/provider binding through the vault, use bounded retries/backoff, audit outcomes without secret values, and require explicit operator enablement.
- PR remains draft; no merge or deployment.
