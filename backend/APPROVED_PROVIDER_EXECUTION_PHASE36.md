# Phase 36 — Approved Provider Execution Boundary

## What this phase adds
- A bounded worker handler that resolves task and provider profiles through an owner-scoped server-side context loader.
- It accepts only a queue claim and AbortSignal; it does not accept client-provided prompts, profiles, credentials, provider assignments, or GitHub destinations.
- It rechecks task owner, approved status, plan SHA-256, GitHub account/repository binding, and all four unique provider assignments against the stored profiles before calling the orchestrator.
- It returns only a bounded review-ready result. It does not authorize code edits, shell execution, GitHub writes, merge, or deployment.
- Output is limited to 16,000 characters per role response and 64,000 characters total.

## Activation and cost boundary
- The handler is disabled by default.
- This module is not wired into the production runtime or production worker.
- The existing production worker remains disabled and its queue confirmation verifier remains fail-closed.
- Tests use a mock gateway only. No external provider requests, real credentials, paid API usage, or billing actions are performed.
- Do not enable this handler in production until provider spend limits, rate limits, concurrency controls, adult-controlled billing review, and a separately reviewed execution authorization flow are in place.

## Validation
Run `cd backend && npm test`. Tests cover disabled defaults, owner-scoped context loading, plan and repository binding, assignment integrity, cancellation, and bounded outputs.
