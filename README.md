# AI Team Control Center

A standalone web dashboard and GitHub Actions starter for coordinating ChatGPT, Claude, Gemini, and DeepSeek on explicitly selected GitHub repositories.

## Project structure

- `web/` — browser dashboard preview (not connected to AI providers or GitHub yet).
- `backend/` — minimal Node.js security foundation and pure task-domain validation.
- `backend/AUTHORIZATION_DESIGN.md` — sign-in, GitHub account, and approval security specification.
- `backend/TASK_DATA_MODEL.md` — Phase 5 task lifecycle and database design.
- `backend/migrations/` — proposed PostgreSQL schema; not applied.
- `.github/workflows/` — manually triggered GitHub Actions scaffold.
- `.github/AI_TEAM_PROMPT.md` — operating rules for the AI team.

## Safety and approval rules

- Workflows are manually started with `workflow_dispatch`; no push, schedule, pull-request, or deployment triggers are configured.
- The current workflow only validates and records a task request. It does not call AI APIs, modify repository files, create branches or pull requests, merge, or deploy.
- Select the GitHub account and target repository explicitly for every run. Never silently switch accounts or repositories.
- The user approves the complete task plan once before work begins. Changes to account, repository, plan, or permissions require fresh approval.
- The user alone approves pull-request merges and deployments. Never merge or deploy automatically.
- Stop scheduling further AI work when the task is complete. Cancellation of already-running external jobs will require provider-specific support.
- Keep provider credentials and GitHub authorization tokens on a trusted backend only. Never put secrets in browser JavaScript, HTML, workflow logs, or committed files.
- Use least-privilege permissions and obtain appropriate adult review before enabling paid services or billing.

## Current status

**Phase 5 — database and task management foundation.** Pure task lifecycle and approval-binding logic with tests is included, along with a proposed PostgreSQL schema. No database is provisioned or connected; authentication, persistent task API, workers, GitHub authorization, and AI integrations remain unimplemented.

## Run locally

Requirements: Node.js 20 or newer.

```sh
cd backend
npm test
npm start
```

Then open `http://127.0.0.1:3000/health`.

This project intentionally does not deploy anything.
