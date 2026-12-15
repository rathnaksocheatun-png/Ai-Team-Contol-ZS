# Phase 103 — Repository Privacy and GitHub Protection Gate

Status: **BLOCKED — owner-side settings and independent verification required**

This document records a source-level review only. It does not certify repository security or production readiness.

## Verified observations

- The repository metadata reports visibility as `public`. Source files and documentation are therefore publicly readable.
- Pull request #38 remains open, Draft, and unmerged. Its base branch is `phase-35-worker-runtime-integration`.
- The current workflow files use immutable commit SHAs for checkout and setup-node, and checkout disables persisted credentials.
- The Railway staging workflow installs `@railway/cli` without pinning a version.
- The AI Team workflow is a validation scaffold; it does not call AI APIs or modify a target repository.
- Requests to read branch protection and ruleset endpoints were denied by the connected GitHub integration (HTTP 403). This is **unknown**, not evidence that protections are absent.
- The following conventional paths were not found on the reviewed branch: `SECURITY.md`, `.github/dependabot.yml`, `.github/workflows/secret-scan.yml`, `.github/workflows/codeql.yml`, and `.github/workflows/dependency-review.yml`. Their absence at these paths does not rule out equivalent account-level or differently named controls.

## Required owner-side actions

1. The repository owner should decide whether to change visibility from Public to Private. Do not make this change automatically.
2. Review the complete Git history and current repository contents for accidentally committed credentials. Never copy discovered credential values into issues, logs, or chat. Revoke and rotate any exposed credential immediately.
3. Configure and verify branch protection or rulesets for the active development branch, the PR base branch, and `staging`:
   - require pull requests and at least one independent approval;
   - require the relevant CI checks;
   - dismiss stale approvals after new commits;
   - restrict force pushes and branch deletion;
   - require conversation resolution;
   - prevent bypass except for a documented emergency process.
4. Configure and verify GitHub Environment `railway-staging` with required reviewers, restricted deployment branches, and narrowly scoped secrets/variables.
5. Add and verify secret scanning / push protection, dependency review, Dependabot security updates, and CodeQL or an equivalent code-scanning workflow where supported.
6. Pin Railway CLI to a reviewed exact version or immutable distribution and verify its integrity before staging deployment.
7. Obtain an independent review before any release gate is considered complete.

## Release boundary

Until these actions are verified:
- keep PR #38 Draft and unmerged;
- keep the execution worker disabled;
- do not configure production credentials or enable production deployment;
- do not apply persistent database migrations or activate real user uploads;
- do not enable paid services without account-owner and appropriate trusted-adult review.

## Completion criteria

Phase 103 can be marked complete only after the owner-side settings are configured, their effective state is independently verified, credential-history review is complete, and the evidence is recorded. A source-code inspection alone is insufficient.
