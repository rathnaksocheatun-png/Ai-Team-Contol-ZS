# Phase 35 — Worker Runtime Integration

## Runtime composition
- Production runtime constructs the PostgreSQL execution queue adapter and a single-slot bounded worker runtime.
- The worker is explicitly disabled in production composition; it is not started on boot and no polling timer is created.
- The worker exposes a single manual run operation for controlled harnesses, status, and shutdown. Shutdown prevents later claims and aborts active work.
- Default worker handler is deliberately unavailable and fails closed. The production queue confirmation verifier also returns false, so enqueue attempts are rejected until a separately reviewed trusted authorization flow is implemented.

## Bounds
- One worker slot only.
- Per-job timeout defaults to 30 seconds and cannot exceed 120 seconds.
- Handler receives AbortSignal and heartbeat capability; it must honor cancellation.
- Queue leases and retry limits remain enforced by the PostgreSQL queue store.
- Failure output is reduced to safe codes; provider response contents are not exposed.

## Deliberate non-activation
- No worker starts automatically; production worker is hard-disabled.
- No provider calls, provider charges, GitHub reads/writes, shell execution, branch/commit/PR creation, merge, or deployment.
- Queue enqueue is denied by the fail-closed confirmation verifier.
- Migrations 009 and 010 are not applied to a live database.
- Merge and deployment remain manual.
