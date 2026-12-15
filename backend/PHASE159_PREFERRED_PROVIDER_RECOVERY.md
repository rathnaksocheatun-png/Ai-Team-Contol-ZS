# Phase 159 — Preferred Provider Recovery at Durable Checkpoints

Status: optional recovery adapter and orchestrator hook added; exact-head CI validation pending.

- Added a preferred-provider recovery adapter that inspects owner-scoped role assignments and the latest completed checkpoint produced by the currently active substitute.
- It probes the original preferred profile only when that profile is still enabled, ready, and in the exact same recorded billing mode.
- Restoration occurs only after a trusted injected health probe returns `verified: true`.
- The durable failover store performs the final restore using the current assignment version and a completed checkpoint; concurrent assignment changes fail closed.
- The whole-run orchestrator invokes the optional recovery callback after each completed stage and when resuming a previously completed stage. It never runs between an incomplete stage's provider attempts.
- Production adapter composition exposes recovery only when a trusted probe is injected. No probe or provider health request runs merely by constructing the runtime.

## Safety
Recovery is optional and not configured in the current runtime. No provider probe, paid usage, worker activation, merge, or deployment occurred.
