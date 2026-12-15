# Phase 110 — Security Automation Foundation

Date: 2026-12-15

## Changes added

1. `.github/dependabot.yml`
   - Weekly npm dependency update checks for `/backend`.
   - Weekly GitHub Actions dependency update checks.
   - Limits automated open update PRs to five per ecosystem.

2. `.github/workflows/codeql.yml`
   - CodeQL analysis for JavaScript/TypeScript on pull requests, selected branch pushes, and weekly schedule.
   - Uses immutable commit references for checkout and CodeQL Action.
   - Grants only contents read, security-events write, and pull-requests read.
   - Uses interpreted-language build mode `none`; no application deployment or runtime secrets.

3. `.github/workflows/dependency-review.yml`
   - Reviews dependency changes in pull requests.
   - Fails on newly introduced high or critical severity vulnerabilities.
   - Uses an immutable action commit and read-only contents permission.

## Secret scanning boundary

A separate secret-scanning-review workflow was deliberately not added. The reviewed upstream action cannot read secret-scanning alerts with the built-in `GITHUB_TOKEN`; it requires a separately provisioned token with secret-scanning-alert read permission and, for PR comments, pull-request write permission. Such a token can read detected secret values. Creating or storing that credential is an owner-controlled security decision and is not appropriate to automate in this phase.

GitHub native Secret Scanning and Push Protection remain owner-side settings to verify and enable where available. A repository workflow cannot prove those settings are enabled. If a credential is found, treat it as compromised and have the account owner revoke/rotate it immediately; never copy secret values into issues, logs, or chat.

## Known limitations

- Dependabot update PRs depend on GitHub dependency graph and repository settings.
- Dependency Review depends on GitHub's dependency review API and dependency graph availability.
- CodeQL results require code-scanning support and successful workflow execution; adding the workflow alone is not proof of a completed scan.
- No lockfile was present in the inspected backend package at the start of this phase; deterministic dependency installation remains a separate engineering task.
- This is automation scaffolding, not a penetration test, secret-history audit, or security certification.

## Safety and release status

- No API keys, PATs, Railway tokens, or other credentials were added.
- No paid service, billing, database migration, worker, or deployment was activated.
- PR #38 must remain Draft and unmerged.
- Branch protection, ruleset enforcement, secret scanning, push protection, and Actions organization policy remain owner-side verification items.
