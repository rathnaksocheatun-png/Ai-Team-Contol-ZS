# Phase 175 — Manual-Only Staging Deployment Gate

Status: workflow changed and source-verified. No deployment was dispatched or performed.

## Finding

The existing Railway staging workflow was triggered automatically by pushes to the `staging` branch. Although it used the protected `railway-staging` environment, the push trigger itself did not satisfy the project's explicit approval-before-deployment invariant.

## Change

Updated `.github/workflows/railway-staging.yml`:

- Removed the automatic `push` trigger.
- Deployment workflow now starts only through `workflow_dispatch`.
- Added required boolean input `confirm_staging_deploy`, defaulting to `false`.
- The deployment job runs only when that input is explicitly `true` and the selected ref is exactly `refs/heads/staging`.
- Retained the `railway-staging` GitHub Environment gate, existing backend test prerequisite, token/service configuration checks, and pinned Railway CLI version.
- Retained read-only repository permissions.

## Verification

Fetched the committed workflow from the feature branch and verified:
- no `push` trigger remains;
- `workflow_dispatch` exists;
- the deployment job requires the explicit true confirmation input;
- the job remains scoped to the staging branch and protected GitHub Environment.

No workflow was dispatched. No Railway token was read or used. No deployment occurred.

## Remaining owner-side requirement

The repository owner must verify that the GitHub `railway-staging` Environment has required reviewers configured and that only intended people can approve deployment. The workflow file alone cannot prove the environment's live protection settings. Production deployment must remain a separate, human-controlled process.

## Safety

- PR #38 remains Draft and unmerged.
- No merge or deployment was performed.
- Production worker and scheduler remain disabled.
- No live AI provider calls, paid usage, GitHub writes, or persistent database migration occurred.
