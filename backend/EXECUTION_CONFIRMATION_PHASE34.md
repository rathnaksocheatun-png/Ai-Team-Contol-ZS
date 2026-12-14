# Phase 34 — Execution Confirmation API Integration

This phase exposes the Phase 33 one-time confirmation service through authenticated, owner-scoped HTTP routes.

## Routes

- `POST /api/execution-runs/:runId/confirmation-challenge` — loads the run using the authenticated owner and returns a short-lived opaque challenge once.
- `POST /api/execution-runs/:runId/confirm` — requires the challenge, exact approved plan digest, and both safety acknowledgements.

Both routes inherit the execution route's secure-transport and exact-origin checks, authenticated session verification, bounded JSON body handling, no-store response headers, and generic error mapping.

The confirmation API always reloads the run by authenticated owner and derives provider/model assignments from the stored run. Client-supplied assignments are ignored. Missing, expired, or cross-owner runs cannot be used to confirm.

## Safety boundary

Confirmation is a consent record only. It does not enqueue or start a worker, call an AI provider, create a charge, execute shell commands, or write to GitHub. Provider calls and GitHub writes remain disabled. Migration 010 must be reviewed and applied separately by an authorized database operator; this phase does not run migrations or connect to a live database. Merge and deployment remain manual.
