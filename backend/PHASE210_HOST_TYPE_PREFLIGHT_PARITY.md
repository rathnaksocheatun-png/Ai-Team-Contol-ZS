# Phase 210: Optional HOST Type Parity

## Finding

The production runtime passes `env.HOST` directly to `server.listen`, using the default host only when the value is nullish. The static preflight did not inspect `HOST`, so a non-string value could be reported as configured even though the runtime listener cannot use it as a hostname.

## Changes

- Add an optional HOST type check to preflight.
- Preserve nullish default behavior.
- Preserve string values without rewriting them, matching runtime behavior.
- Reject explicitly supplied non-string values.
- Add tests for absent, null, empty, IPv4, IPv6, hostname, numeric, boolean, object, and array values.

## Scope and safety

This is static configuration validation and tests only. No network/database access, provider writes, worker activation, merge, or deployment is performed.

## Verification

GitHub Actions must pass on the exact PR head SHA before this phase is considered verified. CI success does not establish production readiness.
