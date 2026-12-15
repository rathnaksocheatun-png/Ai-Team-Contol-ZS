# Phase 66 — AI Limit Monitor, Automatic Failover & UX/UI

## Status

Design and UI foundation added. This phase does not activate live provider execution or the execution worker. The provider monitor currently renders an honest UNKNOWN state until server-side telemetry is connected.

## Visual system

- Vanta Black (#000000) is the page canvas.
- Near-black surfaces (#050705 / #080b08) distinguish panels without introducing additional theme colors.
- Neon Green (#39FF14) is the only accent color for primary actions, focus rings, status accents, and active navigation.
- Avoid red, blue, purple, amber, gradients with other hues, and provider-brand colors.
- Keep text contrast high; use neutral grey for secondary copy.
- Preserve responsive layout and reduced-motion support.
- Do not communicate state by color alone: every state includes a readable label and explanatory text.

## UX information architecture

1. Overview — system summary, safety state, recent activity.
2. GitHub — explicit account and repository selection for each task.
3. AI Team — role assignments and provider readiness.
4. Providers — credential profiles, model selection, Free/Paid mode, limit monitor, failover history.
5. New Task — task brief and explicit target.
6. Review — inspect and approve the complete plan.
7. Admin — single-admin maintenance and three-person access overview.

Mobile behavior: collapse the sidebar navigation, use one-column forms, keep provider status cards readable, and preserve large touch targets.

## Provider monitor states

Each provider profile exposes one of these explicit states:

- AVAILABLE — last verified request succeeded and no active cooldown exists.
- NEAR_LIMIT — only when the provider returns trustworthy remaining-quota telemetry and the threshold is known.
- RATE_LIMITED — a request was throttled; record Retry-After when supplied.
- QUOTA_EXHAUSTED — distinguishable only when provider response evidence confirms quota exhaustion.
- PAUSED — temporarily excluded from selection until a known retry time or a conservative backoff expires.
- BACKUP_ACTIVE — currently substituting for a paused original provider; display both original and active provider.
- RECOVERED — provider has passed a safe recovery check and can resume at the next stage boundary.
- UNKNOWN — no trustworthy current telemetry. Never invent quota percentages or imply a live check.

Do not interpret all HTTP 429 responses as exhausted monthly quota. Preserve separate error categories:
- rate_limited / throttling
- quota_exceeded / exhausted allocation
- authentication / invalid or revoked credential
- billing_error / payment or account billing issue
- request_rejected / invalid model or request
- provider_unavailable / upstream 5xx
- network / timeout / cancellation

Only rate limiting and confirmed quota exhaustion enter the temporary provider pause path. Authentication and billing errors require user/admin action; they must not cause repeated automatic retries. Request errors must be corrected rather than failed over. Upstream/network failures use bounded retry policy and are not labelled quota exhaustion.

## Automatic failover policy

1. Preserve the originally selected provider profile and model as the task's preferred provider.
2. On a confirmed temporary limit, persist the failure category, observed time, Retry-After/cooldown, and task checkpoint.
3. Select an enabled, verified, healthy backup profile in the same user-selected billing mode only.
4. Never silently switch Free to Paid. Never infer that a user-declared Free profile is guaranteed free.
5. Exclude the original paused profile and avoid reusing a provider already assigned to another role when role uniqueness is required.
6. Record each substitution with task ID, role, original profile, backup profile, reason, timestamps, and correlation ID. Never record credentials or prompt secrets in audit logs.
7. Resume from the last durable checkpoint. Enforce idempotency so a failed request cannot create duplicate task execution or duplicate GitHub writes.
8. Recheck recovery only through safe provider status/health mechanisms or a bounded retry at a safe stage boundary. Do not issue repeated paid generation calls solely to poll quota.
9. When the original provider is verified recovered, restore it at the next safe stage boundary. Do not switch in the middle of a request.
10. If no eligible backup exists, pause/queue the task and explain why. Never cross billing modes to keep work running.
11. User cancellation and task stop always take priority over failover/recovery.

## Persistence and API design requirements

A production implementation needs durable provider-health and failover records, not process-memory-only state. Proposed entities:
- provider_health: profile_id, state, reason_code, observed_at, retry_after, cooldown_until, last_success_at, updated_at.
- provider_failover_events: task_id, role, original_profile_id, active_profile_id, reason_code, switched_at, recovered_at, correlation_id.
- task_provider_assignments: task_id, role, preferred_profile_id, active_profile_id, billing_mode, checkpoint_id, version.

All records must be scoped to the authenticated user. Use transactional updates or optimistic versioning to prevent two workers from selecting conflicting backups. Keep audit records append-only. Add retention limits and redact user content.

API responses must expose safe status fields only: provider ID, profile ID, state, reason code, observed timestamp, retry time if known, active substitution mapping, and usage totals where provider response data supplies them. Never expose API keys, vault references, raw upstream error bodies, or secret-bearing headers.

## Acceptance criteria before enabling failover

- Adapter tests classify each supported provider's rate-limit, quota, authentication, billing, request, and upstream failures without collapsing categories.
- Retry-After parsing is tested for valid, invalid, and missing values.
- A confirmed rate limit pauses only the affected profile.
- Same-mode backup selection is deterministic, verified, enabled, and user-scoped.
- No Free-to-Paid automatic fallback is possible, including under concurrency.
- Multiple workers cannot double-run a task or double-write a GitHub change.
- A task resumes from a durable checkpoint.
- Original provider recovery restores the preferred provider at a safe stage boundary.
- No backup available results in a visible paused/queued task.
- Audit logs include substitutions and recovery but never credentials.
- UI distinguishes UNKNOWN from AVAILABLE and never fabricates percentage usage.
- Accessibility: keyboard navigation, focus visibility, semantic status text, and reduced-motion support.
- Worker stays disabled until security, persistence, integration, and end-to-end gates are reviewed and explicitly approved.

## Current implementation boundary

This phase adds the Vanta Black / Neon Green stylesheet, links it from the dashboard, and adds the initial AI Limit Monitor panel. The displayed UNKNOWN cards are static UI scaffolding, not live provider telemetry. The existing provider gateway currently performs a single selected-profile request; it does not yet implement persistent health tracking or automatic failover. The execution worker remains disabled. PR #38 remains Draft and unmerged.


## Phase 66 implementation progress (incremental)

Implemented on the feature branch:
- Provider adapter failures now include sanitized categories for rate limiting, confirmed quota signals, billing errors, authentication failures, rejected requests, and upstream availability.
- Retry-After supports delta-seconds and HTTP-date parsing, bounded to 24 hours. Missing or malformed hints remain unknown.
- Error messages remain generic and do not include upstream response bodies or credentials.
- Pure policy helper isTemporaryProviderLimit identifies only rate_limited and quota_exceeded as temporary limit events.
- Pure policy helper selectAutomaticFailoverProfile selects a deterministic, verified, enabled profile in the same billing mode, excludes the failed provider and any provider already assigned to another role, and returns null when no eligible backup exists.
- Limit fallback notices are no longer produced for authentication, billing, malformed request, network, or upstream availability errors.

Not implemented yet:
- Durable provider-health/failover storage, transactional locking, task checkpoints, append-only audit events, recovery scheduler, and automatic provider routing are not yet wired into the task or execution APIs.
- The UI currently shows static UNKNOWN cards and does not poll live provider-health data.
- Existing manual provider selection UI remains until an end-to-end automatic failover path is implemented and tested.
- Execution worker remains disabled.

Verification:
- Added Node test coverage for error classification, Retry-After parsing, same-mode selection, role-provider exclusion, and non-limit failure handling.
- GitHub Actions did not report a pull_request workflow run for the latest policy-test commit at the time of this update. Tests must be run in CI or a trusted local Node 20+ environment before merge.
