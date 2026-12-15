# Phase 163 — Compose the Bounded Whole-run Orchestrator

Status: production adapter factory now exposes a bounded orchestrator constructor; exact-head CI validation pending.

- Added `createOrchestrator({ queueStore, heartbeatIntervalMs, leaseMs })` to the production provider execution adapter bundle.
- It binds the trusted approved context loader, durable stage ledger, failover outbox, provider stage executor, and optional preferred-provider recovery hook into the bounded whole-run controller.
- The caller must still supply the trusted queue store. The factory does not create or start a worker, poll a queue, schedule work, or call a provider.
- The production worker remains hard-disabled and merge/deployment controls remain separate.
