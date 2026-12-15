# Phase 177 — Manual Deployment Policy Regression Tests

Status: static regression tests added. Exact-head CI validation pending.

## Tests added

Added `backend/deployment-workflow-policy.test.mjs`, which is included by the existing Node test command and checks:

- Railway staging workflow has no automatic `push` trigger.
- Workflow can only be started by `workflow_dispatch`.
- Required `confirm_staging_deploy` boolean defaults to false.
- Deployment job requires the explicit true input and exact `refs/heads/staging`.
- Deployment job depends on successful backend tests.
- Deployment job remains behind the `railway-staging` GitHub Environment.
- The only deploy command targets the staging environment; no production target is allowed.
- Workflow repository permissions remain read-only.

## Why

Phase 175 removed automatic push deployment. These tests make that safety policy a regression-tested contract, so a future workflow edit cannot silently restore push-triggered staging deployment or remove the explicit confirmation gate without failing Backend Unit Tests.

## Safety

No workflow was dispatched. No secrets were read. No Railway deployment occurred. PR #38 remains Draft/unmerged. Production worker and scheduler remain disabled.
