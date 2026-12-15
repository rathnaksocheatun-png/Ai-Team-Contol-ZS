# Phase 209: Preflight and Runtime Limit Parity

## Finding

The production runtime validates optional `PORT` and `SESSION_LIFETIME_SECONDS` values with strict bounded-integer parsing, but the static production configuration preflight did not inspect either variable. A preflight could therefore report a configuration as complete even when runtime startup would reject one of these explicitly supplied values.

## Changes

- Add preflight validation for `PORT` using the runtime's range of 1–65535.
- Add preflight validation for `SESSION_LIFETIME_SECONDS` using the runtime's range of 300–86400.
- Preserve runtime defaults when either variable is absent or nullish.
- Reject explicitly supplied empty, non-string, non-decimal, unsafe, and out-of-range values, matching the runtime parser's string and integer constraints.
- Keep the report limited to variable names; never include configured values.
- Add tests for defaults, boundaries, whitespace-trimmed decimal strings, malformed strings, unsafe-size values, and non-string values.

## Scope and safety

This phase changes only static configuration validation and its tests. It performs no network or database access, does not alter production secrets, does not activate workers, and does not deploy or merge anything.

## Verification

The branch's GitHub Actions checks must pass on the exact PR head SHA before this phase is considered verified. Passing CI is not evidence of production configuration correctness or deployment readiness.
