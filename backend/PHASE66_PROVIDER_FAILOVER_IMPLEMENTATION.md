# Phase 66 — Provider Limit Monitor and Automatic Failover

Status: state-transition engine and unit tests added; durable persistence and automatic routing are not yet integrated. This is not a live failover feature.

## Verified baseline

This document was updated against the current Phase 66 branch head after the provider state engine was added.

Existing implementation:
- `ai-provider-adapters.mjs` classifies provider failures into rate_limited, quota_exceeded, billing_error, authentication, request_rejected, provider_unavailable, and other categories.
- The adapter parses and bounds the Retry-After response header.
- `provider-usage-policy.mjs` includes deterministic same-billing-mode alternative selection through `selectAutomaticFailoverProfile`.
- `provider-management-api.mjs` still returns a manual alternative-selection response after a temporary limit. It does not execute automatic fallback.
- `AIProviderGateway.generate` calls only the explicitly selected profile.
- The frontend's Limit Monitor is a visual status preview; it is not connected to persisted live limit telemetry.
- Production task execution remains disabled. The execution worker must stay disabled until its handler, persistence, idempotency, and security controls are implemented and reviewed.

## Required provider status model

Use these externally visible states:
- `available`: a successful authenticated provider request was observed recently.
- `near_limit`: only when the provider supplies trustworthy remaining-quota telemetry and a documented threshold can be applied.
- `paused_rate_limit`: a rate limit response was observed; resume eligibility is based on Retry-After or bounded backoff.
- `paused_quota`: explicit quota exhaustion was observed; do not guess a reset time.
- `billing_error`: payment or account billing action is required; never auto-retry or fail over as if this were a temporary rate limit.
- `authentication_error`: credentials or authorization need user attention; never auto-retry.
- `provider_unavailable`: transient provider/network failure; use bounded retry policy, distinct from quota exhaustion.
- `unknown`: no trustworthy current observation is available.

Do not infer a percentage, remaining balance, or reset timestamp from token usage. Token usage is not remaining quota.

## Automatic failover contract

1. Only automatically fail over after a positively classified `rate_limited` or `quota_exceeded` response.
2. Do not fail over for billing errors, invalid credentials, permission errors, malformed requests, user cancellation, or unknown errors.
3. Candidate profile must be enabled, ready, owned by the same authenticated user, and explicitly marked with the same billing mode as the selected profile.
4. Never silently move from Free to Paid. `unknown` billing mode is not eligible for automatic failover.
5. Exclude the failed provider ID and providers already attempted for this logical generation request. Do not select two profiles belonging to the same provider as independent backups.
6. Record the original profile, actual profile, failure category, Retry-After hint, attempt count, and task/request correlation ID. Never record credentials, prompts, or provider response bodies in limit events.
7. Retry only a provider generation operation that failed before returning a completed response. Do not replay GitHub writes, merges, deployments, or other side effects as part of provider failover.
8. If no eligible backup exists, return a safe paused/queued outcome. Do not start paid usage without explicit paid-mode selection.
9. When the original provider becomes eligible again, restore it at the next safe task-stage boundary. Do not switch a request or completed stage mid-flight.
10. Use durable state and concurrency control before enabling this in multi-worker production. A process-local Map is not sufficient.

## Recovery and polling

- Honor a valid bounded Retry-After hint for rate limits.
- Without a hint, use capped exponential backoff with jitter and a maximum retry budget.
- Quota exhaustion has no assumed reset time. Re-enable only after a trustworthy provider signal or a successful user-initiated request; do not repeatedly probe a quota-exhausted account.
- Do not make paid provider calls solely to poll status.
- Persist the original provider assignment separately from the temporary substitute assignment.
- Use an idempotency key or durable request state so concurrent workers cannot submit the same logical stage twice.

## UI contract

The Vanta Black / Neon Green interface should display:
- Provider name and model.
- Status label and last observed time.
- Whether the status is live-observed, inferred from a response, or unknown.
- Original provider and temporary substitute relationship.
- Retry eligibility time only when grounded in Retry-After/backoff.
- A clear message when no same-mode backup is available.

Keep the design palette restricted to Vanta Black and Neon Green. Convey status distinctions with text, icons, and accessible labels rather than adding status colors. Never show fabricated usage percentages.

## Acceptance tests before activation

- 429 rate limit with Retry-After pauses the original provider and chooses one same-mode backup.
- Explicit quota exhaustion pauses the original provider without inventing a reset time.
- Billing/authentication/request-rejected errors do not trigger automatic failover.
- Free profiles never fail over to Paid or unknown profiles.
- Same provider duplicate profiles are not treated as independent backups.
- Each attempted provider is recorded once; exhausted candidate lists return a paused result.
- Recovery restores the original provider only at a safe stage boundary.
- Concurrent requests cannot race the durable assignment or duplicate a task stage.
- Audit events contain no API key, prompt, or raw provider response.
- Frontend labels unknown status honestly and exposes substitution history.
- Worker remains disabled until all tests and operational security review pass.

## Release boundary

This phase does not authorize enabling provider calls, task execution, worker activation, PR merge, or deployment. PR #38 remains Draft. A human must review and approve any merge; staging and production remain separate approval gates.
