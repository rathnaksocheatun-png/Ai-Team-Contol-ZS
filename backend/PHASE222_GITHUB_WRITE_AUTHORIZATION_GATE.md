# Phase 222 — GitHub write authorization gate

## Exact change-manifest binding

The authorization gate now derives the manifest digest from the actual proposed change records instead of trusting a caller-provided digest alone.

Each file record must contain:
- `operation`: exactly `create` or `update` (deletes are not authorized).
- `path`: canonical relative repository path, without traversal, absolute paths, backslashes, control characters, duplicate paths, or protected Git/GitHub metadata paths.
- `contentSha256`: SHA-256 digest of the exact proposed file content.

The canonical manifest is sorted by path and serialized consistently before SHA-256 hashing. The computed digest must match both the request and the approved record. The gate also checks owner, manually selected account, immutable repository ID, base ref and commit SHA, plan digest, expiry, exact minimal scopes, and the durable account state enforced by the PostgreSQL store.

## One-time preflight

The existing PostgreSQL store consumes the approval atomically and records the audit event. A consumed, expired, revoked, altered, or replayed approval is refused. The gate returns a preflight-only result with both `githubWritesEnabled` and `providerCallsEnabled` explicitly false.

## Integration coverage

- Unit tests cover deterministic manifest hashing, content changes, duplicate paths, path traversal, protected paths, unsupported operations, exact scope set, identity and immutable-base mismatch, expiry, replay, and fail-closed storage.
- An actual PostgreSQL integration test exercises canonical manifest verification, one-time consumption, replay refusal, and selected-account revocation using the production store implementation.
- CI runs the new integration test against disposable PostgreSQL after applying repository migrations.

## Explicit non-goals / safety boundary

This phase does not implement or activate a GitHub write executor. The gate is a security preflight only; it is not a grant to run arbitrary provider work, merge, or deploy. Production API wiring, GitHub write execution, workers, provider calls, merge, and deployment remain disabled and require separate reviewed authorization.
