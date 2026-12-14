# Phase 28 — AI Team Orchestration Core

## Roles
1. Planner — decomposes the approved task and plan into a checklist.
2. Developer — proposes an implementation approach and code-level guidance; does not edit files.
3. Reviewer — independently checks correctness, security, privacy, and tests.
4. Final Coordinator — synthesizes the three reports, disagreements, unresolved risks, and human review points.

## Controls
- Team assignments require four distinct provider profiles belonging to the authenticated user's already-loaded profile list; every profile must be enabled and verified.
- Only tasks in approved state with a matching SHA-256 plan digest are accepted.
- The first three roles run concurrently; the coordinator runs only after all three reports succeed.
- Every provider request receives an AbortSignal; a failed role aborts sibling work, and a caller cancellation is propagated.
- Each role has bounded output tokens and timeout. API keys remain inside the existing server-side gateway/vault.
- Outputs are bounded and contain role/provider/model metadata only. Vault references and credentials are never copied into team reports.
- The result is marked review_ready and executionSideEffects=false.

## Not activated in production
This phase adds a tested orchestration core only. It does not connect a user-facing endpoint, start live provider requests, create a task run, or change the task lifecycle. This deliberate gate prevents unexpected provider charges and ensures the next phase can add explicit cost/consent UX and durable run history before users can launch multi-provider work.

## No GitHub writes
No repository reads/writes, branch creation, code edits, tests against user repositories, pull requests, merge, or deployment are performed by this orchestration core.
