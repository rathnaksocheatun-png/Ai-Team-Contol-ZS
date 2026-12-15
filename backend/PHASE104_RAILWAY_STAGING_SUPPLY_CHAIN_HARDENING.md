# Phase 104 — Railway Staging Supply-Chain Hardening

Status: **IMPLEMENTED IN WORKFLOW; EXECUTION AND ENVIRONMENT CONTROLS NOT YET VERIFIED**

## Scope
This phase hardens the existing staging workflow only. It does not authorize a staging deployment, production deployment, Railway account creation, paid service activation, or secret configuration.

## Changes
- Pin `@railway/cli` to exact npm version `5.81.1` rather than installing the moving latest tag.
- Verify the globally installed package metadata reports exactly `5.81.1` before invoking the CLI.
- Print the CLI version for build evidence.
- Keep the deploy job dependent on backend tests.
- Keep deployment restricted by the job condition to `refs/heads/staging`.
- Keep the `railway-staging` GitHub Environment boundary.
- Keep GitHub Actions permissions at `contents: read`.
- Keep checkout credentials persistence disabled.
- Keep Railway token and service ID out of source files and pass them only as environment-scoped values at runtime.

## Verification limitations
- The workflow file was updated in the PR branch, but a successful GitHub Actions run for the new commit is required before considering the change validated.
- The GitHub integration has not confirmed whether `railway-staging` has required reviewers or deployment-branch restrictions.
- No Railway project/service, token, or environment variable was configured by this phase.
- No deployment was run.
- Pinning the top-level CLI version does not fully lock every transitive npm dependency. A reviewed lockfile/artifact-digest strategy remains a possible further hardening task.
- The npm package's install lifecycle is retained because the CLI package may rely on its installer; the package is version-pinned and the installed version is checked.

## Release boundary
- PR #38 remains Draft and unmerged.
- No Production deployment exists in this workflow.
- The execution worker remains disabled.
- Do not add credentials to source control or chat.
- Any account, paid service, or billing action requires account-owner and appropriate trusted-adult review.

## Exit criteria
1. Exact-head CI passes after this workflow change.
2. The CLI installation and version assertion are exercised in CI.
3. An authorized repository owner verifies GitHub Environment reviewers and allowed deployment branches.
4. An independent reviewer approves the workflow diff.
5. Staging deployment is considered only through a separate explicit authorization after the above checks.
