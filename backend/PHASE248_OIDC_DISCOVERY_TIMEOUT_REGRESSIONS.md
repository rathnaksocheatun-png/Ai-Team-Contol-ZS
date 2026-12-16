# Phase 248 — OIDC discovery timeout and cancellation regressions

## Scope
- Exercise a stalled discovery fetch and assert the bounded upstream timeout fails closed.
- Verify caller cancellation propagates to the upstream request.
- Verify discovery failures use a stable public error message without exposing provider error details or client credentials.

## Test design
- Uses a deterministic in-memory OIDC client double and a local fetch implementation that waits for AbortSignal.
- Uses a dummy client credential only; no live identity provider or network request is made.
- The timeout case uses the adapter's minimum supported timeout to keep the test bounded.

## Safety boundary
No production or staging runtime, database, provider registration, credentials, worker, GitHub write capability, merge, or deployment is activated.
