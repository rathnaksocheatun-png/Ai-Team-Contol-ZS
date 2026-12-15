# Phase 115 — GitHub Actions Workflow Security Review

Date: 2026-12-15

## Validation before this phase's workflow edit
Reviewed PR #38 at head `ccfd391c4352130e1f3d428b0aa6ed0a87d0bf61`.
- Backend Tests run #289: completed successfully; job log confirms 573 passed, 0 failed, 0 skipped.
- CodeQL run #8: completed successfully.
- Dependency Review run #5: failed with HTTP 403 from GitHub's dependency-review compare API. This is an API access failure, not evidence of a vulnerable dependency.
- PR #38 remained Open, Draft, unmerged, base `phase-35-worker-runtime-integration`.

## Workflow review
Inspected:
- `.github/workflows/ai-team.yml`
- `.github/workflows/backend-tests.yml`
- `.github/workflows/railway-staging.yml`
- `.github/workflows/codeql.yml`
- `.github/workflows/dependency-review.yml`
- `.github/dependabot.yml`

Positive controls observed:
- Workflow permissions are explicitly limited to read-only contents except CodeQL's required security-events write permission and pull-requests read.
- Checkout and setup actions are pinned to full commit SHAs in the inspected workflows.
- Checkout steps in backend and Railway workflows use `persist-credentials: false`.
- AI Team workflow is validation scaffold only; it does not call AI providers or edit repositories.
- Railway deployment job requires the backend test job to pass and is guarded by `github.ref == 'refs/heads/staging'`.

## Change made
Removed the `workflow_dispatch` trigger from `.github/workflows/railway-staging.yml`.

Reason:
- The project's agreed staging model is deployment only after a commit is pushed to the `staging` branch and tests pass.
- A manual dispatch could start the staging workflow against the selected staging ref and create an avoidable manual deployment path.
- The workflow now retains only the `push` trigger for `staging` with the existing path filters.

This change does not deploy anything, create credentials, enable the worker, or alter production behavior. The actual presence of Railway environment secrets and environment protection reviewers remains unverified.

## Outstanding owner-side controls
- Verify branch protection/rulesets and required checks.
- Verify GitHub Actions repository/org policy and environment protection reviewers.
- Verify Dependency Graph availability and resolve the repeated Dependency Review 403.
- Verify native Secret Scanning and Push Protection.
- Repository visibility was observed as Public; no visibility change was made.

## Release boundary
PR #38 remains Draft and unmerged. No merge, staging deploy, production deploy, database migration, worker activation, paid service, or secret change was performed. The workflow change requires fresh CI on its resulting commit before it can be considered validated.
