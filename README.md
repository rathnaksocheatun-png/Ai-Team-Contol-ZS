# AI Team Control Center

A standalone web dashboard and GitHub Actions starter for coordinating ChatGPT, Claude, Gemini, and DeepSeek on explicitly selected GitHub repositories.

## Project structure

- `web/` — browser dashboard preview (not connected to AI providers or GitHub yet).
- `backend/` — minimal Node.js security foundation; only a health endpoint is enabled.
- `backend/AUTHORIZATION_DESIGN.md` — Phase 4 sign-in, GitHub account, and approval security specification.
- `.github/workflows/` — manually triggered GitHub Actions scaffold.
- `.github/AI_TEAM_PROMPT.md` — operating rules for the AI team.
- `tests/` — project test plan placeholder.
- `.env.example` — local backend configuration names only; no credentials.
- `.gitignore` — excludes local secrets and generated files.

## Safety and approval rules

- Workflows are manually started with `workflow_dispatch`; no push, schedule, pull-request, or deployment triggers are configured.
- The current workflow only validates and records a task request. It does not call AI APIs, modify repository files, create branches or pull requests, merge, or deploy.
- Select the GitHub account and target repository explicitly for every run. Never silently switch accounts or repositories.
- The user approves the complete task plan once before work begins. Changes to account, repository, plan, or permissions require fresh approval.
- The user alone approves pull-request merges and deployments. Never merge or deploy automatically.
- Stop scheduling further AI work when the task is complete. Cancellation of already-running external jobs will require provider-specific support in a future implementation.
- Keep provider credentials and GitHub authorization tokens on a trusted backend only. Never put secrets in browser JavaScript, HTML, workflow logs, or committed files.
- Use least-privilege permissions and obtain appropriate adult review before enabling paid services or billing.

## Current status

**Phase 4 — authorization design.** The Node.js backend still exposes only `GET /health`. The authentication and GitHub authorization security specification is documented, but actual login, OAuth, sessions, GitHub App connection, token storage, database, task endpoints, and AI integrations are not implemented.

## Run the backend locally

Requirements: Node.js 20 or newer.

```sh
cd backend
npm test
npm start
```

Then open `http://127.0.0.1:3000/health`.

## Preview

Open `web/index.html` locally to view the dashboard preview. It is a static preview only and does not connect to GitHub or any AI service.

## Workflow

In GitHub, open **Actions** and manually run **AI Team — Manual Task**. The workflow requires an explicit repository, task description, and approval checkbox. At this stage it only validates the request and writes a summary to the run.

This project intentionally does not deploy anything.
