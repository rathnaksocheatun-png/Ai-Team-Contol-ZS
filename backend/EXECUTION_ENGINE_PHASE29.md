# Phase 29 — Execution Engine Preflight and GitHub Actions Gate

## Implemented
- An authenticated execution-preflight API accepts only an already-approved task.
- It re-hashes the stored plan and checks the approval digest and exact GitHub account/repository selection.
- It rechecks that the GitHub App installation is still active and the selected repository is still accessible.
- It requires four different, enabled, verified, owner-scoped provider profiles assigned to Planner, Developer, Reviewer, and Coordinator.
- A durable PostgreSQL run record is created with a 30-minute expiry. It contains only profile identifiers/role metadata and the exact approved target.
- Users can read or cancel only their own preflight records.
- GitHub Actions remains manual and validation-only. Workflow permissions are contents: read. It cannot write repository contents, open PRs, merge, or deploy.

## Explicit activation boundary
This phase intentionally does NOT call AI providers, spend provider credits, queue background work, create branches, write files, run code from the target repository, or open pull requests. The record state is awaiting_execution_confirmation, not running. This prevents a boolean checkbox or stale plan approval from silently authorizing billable multi-provider execution.

## Next activation requirements
- A separate, explicit confirmation for possible provider usage/cost, shown with the provider/model list.
- Durable run lifecycle, bounded retries/timeouts, and effective cancellation.
- A reviewed change-set format and path/size validation before any repository write.
- A separate human approval of the final proposed diff before creating a branch/commit/PR.
- GitHub App installation token scoping and a minimal contents:write action only at the final, user-approved step.
- Merge and deployment remain manual and outside the AI runner.
