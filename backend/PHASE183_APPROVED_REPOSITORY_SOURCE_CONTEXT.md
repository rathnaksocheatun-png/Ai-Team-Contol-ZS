# Phase 183 — Approved Repository Source Context Boundary

Status: isolated source-context validation primitive and tests added; not yet wired to HTTP routes, GitHub content retrieval, Build planner prompts, or execution approvals.

## Findings

The existing Build task API verifies the authenticated user's selected GitHub account and exact repository through the existing installation-backed repository listing API. The planner explicitly states that it must not claim to have inspected repository files. No read-only source-file retrieval path is currently composed into the Build planner.

## Implemented boundary

`approved-repository-source-context.mjs` provides a pure validation and snapshot builder for content fetched by a future trusted GitHub App installation adapter.

- Binds the context to authenticated user ID, selected GitHub account ID, repository ID, exact repository full name, and an immutable 40–64 character commit SHA.
- Requires explicit `acknowledgedSourceSharing: true`; this is a request-level acknowledgement, not a substitute for a separately persisted approval record.
- Requires explicit file selection: 1–12 unique relative paths.
- Allows only a narrow set of text/code extensions.
- Rejects traversal, absolute paths, backslashes, control characters, credential/secret file names, unsupported extensions, symlinks, submodules, binary/NUL-containing data, and invalid UTF-8.
- Enforces 32 KiB per file and 128 KiB total.
- Computes SHA-256 for each file and a deterministic context digest over the owner/account/repository/ref and selected file metadata.
- Freezes the returned context and file list. It does not perform network requests, write to GitHub, persist data, log file contents, or call an AI provider.

## Tests

Regression tests cover acknowledgement, path traversal, absolute paths, duplicate paths, secret paths, unsupported file types, symlinks, submodules, binary content, invalid refs, mismatched files, identity binding, and all size/count limits.

## Deliberate non-goals / remaining integration work

- No route is exposed yet. The primitive cannot be called by a browser or user until the read-only API and server routing are separately implemented.
- No GitHub content API is called yet. A future adapter must use the selected installation only and read a single immutable commit snapshot. It must not request write scopes.
- No source content is sent to any AI provider in this phase. A future prompt integration must require a separate explicit preview-and-approval action, bind the source context digest to the task plan and execution approval, and avoid silently sharing source with multiple providers.
- No database migration, persistent storage, worker activation, provider call, GitHub write, merge, or deployment is included.

## Release and safety status

The worker and scheduler remain disabled. PR #38 remains Draft and unmerged. Dependency Review's GitHub API 403 remains an unresolved release gate. Repository visibility is still public; do not add private source material or secrets to this repository.
