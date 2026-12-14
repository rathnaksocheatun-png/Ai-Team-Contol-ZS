# Phase 36 — AI Provider Execution Integration

## Fifth provider added — Grok (xAI)
- Added `xai` / `Grok (xAI)` to the supported provider registry.
- Added the xAI OpenAI-compatible chat endpoint and authenticated model catalog endpoint.
- Grok is an alternative for one of the existing four AI roles; the role count and approval workflow are unchanged.
- This is code support only. Tests use local mock responses; no live xAI calls, credentials, or billing are used.

## Delivered
- Added a server-side execution-plan builder that reads the provider assignments already persisted on an owner-bound execution run.
- Validates task ownership, approved task state, plan SHA-256, run state, all four AI roles, provider identity, model identity, and current profile readiness.
- Rejects profile substitution, disabled or unverified profiles, duplicate provider use, incomplete role assignment, and stale task plans.
- Produces an ordered, credential-free stage plan for planner, developer, reviewer, and coordinator roles.

## Deliberate non-activation
- This phase is plan-only: `providerCallsEnabled=false`, `githubWritesEnabled=false`.
- No vault access, credential resolution, external HTTP requests, AI provider calls, or provider charges.
- The plan builder is not connected to the production worker handler.
- The production worker remains disabled and its queue confirmation verifier remains fail-closed.
- No GitHub file edits, branches, commits, pull-request creation, merge, or deployment.
- No database migration is required or applied.

## Validation
- Unit tests use local fixtures only and do not require provider credentials or network access.
- The Grok provider remains unconfigured by default; live provider calls remain outside this phase.
- Run with Node.js 20+: `cd backend && npm test`.
