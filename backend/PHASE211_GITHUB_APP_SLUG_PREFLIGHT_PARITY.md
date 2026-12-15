# Phase 211: GitHub App Slug Preflight Parity

## Finding

The production runtime conditionally enables GitHub App integration when `GITHUB_APP_SLUG` is truthy. The runtime adapter then enforces a lowercase GitHub App slug grammar and a maximum length of 39 characters. Static preflight did not validate this optional setting, so it could report configuration as valid even though runtime construction would reject the slug.

## Changes

- Validate `GITHUB_APP_SLUG` only when it is truthy, matching the runtime feature-enable condition.
- Match the adapter's exact lowercase slug grammar and 39-character maximum.
- Preserve absent, null, and empty-string values as the disabled optional configuration.
- Add tests for valid slugs, invalid characters, invalid boundaries, excessive length, and truthy non-string values.

## Scope and safety

Static configuration validation and tests only. No GitHub App credentials are accessed, no provider API calls are made, no workers are activated, and no merge or deployment is performed.

## Verification

GitHub Actions must pass on the exact PR head SHA before this phase is considered verified. Passing CI does not establish that GitHub App credentials or live permissions are configured.
