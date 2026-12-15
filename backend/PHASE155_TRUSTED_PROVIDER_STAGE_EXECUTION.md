# Phase 155 — Trusted Provider Stage Execution

Status: implementation added; exact-head CI validation pending.

## Components
- `provider-stage-execution-adapter.mjs` bridges the durable attempt ledger, owner-scoped provider profiles, `AIProviderGateway`, and encrypted result-artifact storage.
- Each call requires the exact claimed run, stage, attempt, worker, fencing token, profile, and explicit billing mode.
- Provider output is stored through the encrypted artifact interface; only an opaque artifact reference and SHA-256 digest are returned to the stage ledger.
- Genuine provider rate-limit/quota evidence is bound to a freshly loaded owner/task/approval/assignment/checkpoint context.
- A backup is selected only through an injected server policy and must be another ready provider profile in the exact same billing mode. The durable failover transaction independently revalidates the binding.
- Network errors, authentication failures, malformed output, and other non-limit failures do not trigger provider failover.

## Safety
No provider API call was made by this implementation work. The adapter is not wired to an active worker; no worker or scheduler is enabled.
