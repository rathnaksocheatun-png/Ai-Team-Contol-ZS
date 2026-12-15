# Phase 162 — Compose the Trusted Approved Context Loader

Status: production adapter composition now includes the owner-scoped context loader; exact-head CI validation pending.

- The production provider execution composition now returns `loadContext` together with the stage store, failover store, encrypted artifact store, stage executor, and optional preferred-provider recovery callback.
- This removes the need for a caller to recreate the approved-task/run/worker/lease/plan/assignment checks.
- The returned loader is read-only and does not access repository source files, call providers, enqueue work, or activate a worker.
- A repository-content reader and an approved stage prompt builder remain separate trusted dependencies because they require explicit GitHub installation access and scope-specific prompt construction.
