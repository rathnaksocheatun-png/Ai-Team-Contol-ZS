# Phase 178 — AI Team Workflow Safety Regression Tests

Status: static regression tests added. Exact-head CI validation pending.

## Tests added

Added `backend/ai-team-workflow-policy.test.mjs` to protect the current manual AI Team workflow boundary:

- Only `workflow_dispatch` may start the workflow; no push or pull-request trigger is allowed.
- The complete task plan requires an explicit boolean `plan_approved` input.
- The workflow's GitHub token remains read-only (`contents: read`).
- No repository write permissions or secret references are allowed in this scaffold.
- The workflow summary must continue to state that no AI APIs were called and no repository files were changed.
- Merge and deployment must remain outside this workflow.

## Why

The product's intended future GitHub branch/edit/test/PR workflow is not implemented yet. This workflow remains a request-validation scaffold, not an autonomous code-writing agent. These tests prevent it from silently gaining repository write capability before the separately reviewed approval-bound workflow exists.

## Safety

No AI API was called, no GitHub repository file was changed by the workflow, no secret was accessed, and no deployment was run. PR #38 remains Draft/unmerged.
