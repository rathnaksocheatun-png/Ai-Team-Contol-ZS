# Phase 27 — AI Task Manager and Human Approval

## Included
- Authenticated task planning API. It validates the signed-in user's GitHub installation, re-checks the exact repository through that installation, and requires a verified provider profile owned by that user.
- AI planner prompt is restricted to drafting a plan only. It does not execute code or access GitHub.
- PostgreSQL task persistence uses the existing tasks and task_approvals tables proposed in migration 001.
- Draft tasks bind the authenticated user, GitHub account, repository ID/name, and SHA-256 digest of the exact plan.
- Approval is one-time, owner-scoped, transactionally locked, and expires after 24 hours. Any changed destination or plan digest invalidates approval.
- Authenticated GET /api/tasks, POST /api/tasks/plan, GET /api/tasks/:id, POST /api/tasks/:id/approve routes enforce HTTPS and same-origin mutation checks.
- Approval stops at approved; this phase does not queue or execute work.

## API payloads
POST /api/tasks/plan: prompt, providerProfileId, githubAccountId, repositoryId, repositoryFullName.
POST /api/tasks/:id/approve: planDigest, githubAccountId, repositoryId, repositoryFullName.

## Not activated
- No live provider API is called until a user has configured and verified a provider profile and explicitly requests plan generation. Provider API usage may incur charges; review pricing and obtain an adult's approval before enabling paid usage.
- No GitHub write permissions, branch creation, code edits, job queue, merge, or deployment are added.
- Existing SQL migrations remain proposals until reviewed and applied by an authorized operator.
