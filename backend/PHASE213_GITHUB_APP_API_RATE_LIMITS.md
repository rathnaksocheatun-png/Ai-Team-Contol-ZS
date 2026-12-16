# Phase 213 — GitHub App API rate limits

## Finding

The GitHub App installation and account HTTP API authenticated requests and enforced origin/transport checks, but did not use the shared authentication rate limiter. Other GitHub-facing endpoints, including source browsing and approval management, already fail closed when their limiter is unavailable and return 429 when a request is denied.

## Changes

- Add distinct rate-limit action keys for installation start, installation callback, account listing, repository listing, and account disconnect.
- Require the shared limiter for every request under the GitHub App API prefix.
- Fail closed with 503 if the limiter is missing or throws; return 429 when it denies a request.
- Wire the production runtime's shared limiter into the GitHub App HTTP API.
- Add regression tests for each action bucket, missing/throwing limiter, and denied requests.

## Security boundaries

- Authentication still precedes rate-limit evaluation.
- Existing origin, secure transport, browser-bound installation state, owner-scoped account access, and CSRF checks remain in place.
- Account selection remains explicit; repository access continues through the selected account's GitHub App installation.
- This phase does not add write capabilities, change GitHub App permissions, merge a PR, activate workers, or deploy.

## Validation

CI must run against the exact PR head before this change is considered validated. No production credentials or live GitHub writes are used by these tests.
