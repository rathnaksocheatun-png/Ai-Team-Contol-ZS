# Phase 128 — Trusted Provider Failure Evidence & Classification

## Scope
Add a fail-closed evidence boundary so future orchestration can distinguish a genuine provider rate-limit/quota response from an arbitrary exception. This phase does not activate automatic failover, a worker, a scheduler, provider polling, or durable evidence storage.

## Implementation
- Provider adapter failures now include the adapter's provider family as sanitized metadata.
- Only errors created from an actual non-success HTTP response and classified as rate_limited or quota_exceeded are added to a module-private WeakSet.
- A manually constructed ProviderRequestError, network failure, timeout, cancellation, invalid output, authentication error, billing error, rejected request, or provider 5xx response cannot mint failover evidence.
- Quota classification uses an exact allowlist of known error codes instead of broad substring matching. Unknown 429 responses remain rate_limited; unknown 403 responses remain request_rejected.
- Gateway attaches a non-enumerable evidence object only when the adapter-origin error passes the private trust check.
- Evidence binds authenticated user, selected profile, provider family, team role, explicit billing mode, category, HTTP status, retry hint, random evidence ID, and observation time.
- Evidence requires billing_mode free_tier or paid. Unknown billing mode fails closed.
- Evidence objects are frozen and tracked in a module-private WeakSet; copying or reconstructing the visible fields does not recreate trust.

## Tests added
- Real adapter 429 rate-limit response mints evidence.
- Explicit insufficient_quota / usage_limit_reached response mints quota evidence.
- Billing, authentication, request rejection, provider-unavailable, and 5xx failures do not mint evidence.
- Forged ProviderRequestError instances do not mint evidence.
- Provider/profile mismatch, missing billing mode, and invalid role fail closed.
- Evidence contains no credential or raw provider response body.
- Broad strings such as quota_warning or credit_empty_hint do not get misclassified as exhausted quota.

## Limitations and next gates
- Evidence is currently an in-process capability, not durable database evidence. It cannot survive process restart and must not be treated as a durable audit record.
- Evidence is not yet bound to execution_run_id, stage_id, checkpoint_id, or the durable task plan digest. A trusted orchestrator must bind it to those records before a failover intent can be committed.
- No automatic provider switching or recovery is active.
- No provider API calls, paid usage, migration application, worker activation, GitHub execution, merge, or deployment were performed by this phase.
- Migrations 020–022 remain proposals pending Phase127 disposable PostgreSQL validation.

## Security invariant
Only an actual provider-adapter HTTP response explicitly classified as rate_limited or quota_exceeded may produce this evidence capability. The next integration phase must verify the evidence capability and bind it to the same owner, provider profile, billing mode, approved task, execution run, completed stage checkpoint, and assignment version. No cross-mode fallback is permitted.

## Review status
PR #38 must remain Draft and unmerged. Backend Tests and CodeQL must pass on the exact final commit. Dependency Review Forbidden remains a repository-level blocker and must be fixed without disabling the check.