# Phase 224 — Secure Branch & File Change Planning

## Scope

This phase adds a deterministic, pure planning layer for a future branch and file-change workflow. It does not perform Git operations or call GitHub.

## Branch planning

- Derives a stable branch name from a validated task identifier.
- Rejects malformed task identifiers and an existing branch collision (case-insensitive).
- Does not silently choose another branch or overwrite an existing branch.

## Repository and base binding

- Requires an explicit manually selected GitHub account identifier.
- Requires a separate trusted expected-repository snapshot from the server-side selected-account/repository selection. The submitted repository context must exactly match its account identifier, immutable repository ID, and canonical `owner/name` full name.
- Binds the plan to a validated base ref and immutable 40-character commit SHA.
- Rejects malformed refs and account/repository/base mismatches.

## File plan validation

- Allows only `create` and `update`.
- Create operations must be confirmed absent at the immutable base; update operations must be confirmed present as regular files.
- Rejects traversal, absolute paths, ambiguous segments, non-NFC paths, case-conflicting duplicates, protected Git/GitHub metadata and environment files, and reserved platform names.
- Rejects symlinks, submodules, binary encodings, invalid content digests, oversized files, more than 20 files, and payloads above 1 MiB total.
- Canonicalizes ordering and calculates independent manifest and full plan SHA-256 digests.

## Safety boundary

The planner is a pure in-memory function. It accepts no GitHub client, filesystem, provider, worker, merge, or deployment adapter. It only returns a `dry-run-only` plan. All write, provider, worker, merge, and deployment capability flags remain false.

## CI

Unit tests cover deterministic branch derivation, malformed refs, account/repository/base binding, branch collisions, path traversal and protected paths, case collisions, create/update restrictions, symlink/submodule and binary rejection, size limits, and deterministic digests.
