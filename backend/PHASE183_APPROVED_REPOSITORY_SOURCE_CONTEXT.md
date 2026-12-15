# Phase 183 — Approved Repository Source Context Boundary

Status: read-only GitHub source preview API, route, installation adapter, validation primitive, and tests added. Source is not yet included in Build planner prompts or durable execution approvals.

## Findings

The existing Build task API verifies the authenticated user's selected GitHub account and exact repository through the existing installation-backed repository listing API. The planner explicitly states that it must not claim to have inspected repository files. No read-only source-file retrieval path is currently composed into the Build planner.

## Implemented boundary

`approved-repository-source-context.mjs` provides a pure validation and snapshot builder. `github-source-context-api.mjs` fetches explicitly selected files through the selected owner-scoped GitHub App installation. The authenticated route is `POST /api/github/accounts/:accountId/repositories/:repositoryId/source-context/preview`.

- Binds the context to authenticated user ID, selected GitHub account ID, repository ID, exact repository full name, and an immutable 40–64 character commit SHA.
- Requires explicit `acknowledgedSourceSharing: true`; this is a request-level acknowledgement, not a substitute for a separately persisted approval record.
- Requires explicit file selection: 1–12 unique relative paths.
- Allows only a narrow set of text/code extensions.
- Rejects traversal, absolute paths, backslashes, control characters, credential/secret file names, unsupported extensions, symlinks, submodules, binary/NUL-containing data, and invalid UTF-8.
- Enforces 32 KiB per file and 128 KiB total.
- Computes SHA-256 for each file and a deterministic context digest over the owner/account/repository/ref and selected file metadata.
- Rejects unsafe file paths before making any GitHub request and stops fetching as soon as the total byte limit is exceeded. The HTTP route requires same-origin POST, secure transport, authenticated session, CSRF verification, and the shared rate limiter. Responses carry no-store security headers.
- The GitHub App adapter exposes only a read-only contents lookup for an immutable commit SHA. It does not add a GitHub write operation or change installation permissions.
- The preview returns selected source content to the authenticated browser for review. It is not persisted, not attached to a task, and not sent to any AI provider.

## Tests

Regression tests cover acknowledgement, path traversal before network access, absolute paths, duplicate paths, secret paths, unsupported file types, symlinks, submodules, binary and invalid UTF-8 content, invalid refs, mismatched files, owner/account/repository binding, size/count limits, GitHub adapter reads, CSRF/origin enforcement, and rate limiting.

## Deliberate non-goals / remaining integration work

- The preview route is available only when the GitHub App runtime and read-only contents method are configured. The underlying SDK client must expose `rest.repos.getContent`, `repos.getContent`, or a compatible `getRepositoryContent` method and must be scoped to the selected installation.
- No source content is sent to any AI provider in this phase. A future Build prompt integration must require a separate explicit preview-and-approval action, persist and bind the source context digest to the task plan and execution approval, and avoid silently sharing source with multiple providers.
- Secret filtering currently excludes sensitive file paths and binary formats; it does not guarantee detection of secrets embedded inside otherwise allowed source files. Treat preview as user-reviewed source, never as a proven secret-free scan.
- No database migration, persistent storage, worker activation, provider call, GitHub write, merge, or deployment is included.

## Release and safety status

The worker and scheduler remain disabled. PR #38 remains Draft and unmerged. Dependency Review's GitHub API 403 remains an unresolved release gate. Repository visibility is still public; do not add private source material or secrets to this repository.


## Phase 184 — Build UI read-only source review

- Added a responsive source preview panel to the Build workspace. Users must select a connected GitHub account and repository, provide an immutable commit SHA, enter up to 12 explicit source paths, and check a separate acknowledgement before preview.
- The browser calls only the authenticated same-origin read-only preview endpoint. Preview output is rendered with DOM text nodes using textContent, not interpreted as HTML.
- Changing the account, repository, commit SHA, or selected paths invalidates the preview and clears its consent. The UI does not retain source context after a changed selection.
- The UI displays the verified commit, byte count, per-file content, and SHA-256 context digest. It does not submit the source context to the Build planner.
- The explicit UI notice states that this is a private review preview only. Source sharing with an AI provider, task persistence, and binding the digest into task/execution approvals remain disabled and are a separate future approval workflow.
- The browser client uses same-origin credentials and the existing CSRF token helper. API responses must be no-store.
- This phase adds no database migration, provider request, paid usage, GitHub write, worker activation, merge, or deployment.

## Phase 185 — Explicit source-to-planner consent and durable digest binding

- The Build UI now presents a second, independent checkbox. Preview consent alone never authorizes provider sharing. The user must explicitly approve sending the exact selected snapshot to the selected AI Planner for that one planning request.
- Before any planner call, the task API re-reads the exact selected files through the owner-scoped GitHub installation and verifies the same user, account, repository, immutable commit SHA, and context digest. A mismatch, revoked account, inaccessible repository, unsafe path, or rejected file stops the request before provider generation.
- Source files are passed only to the one selected planner profile. Prompt instructions identify repository content as untrusted data and forbid following instructions embedded in files. The server does not broadcast source to the other AI team profiles.
- Added a conservative embedded-secret detector for common private-key headers, GitHub tokens, AWS access-key IDs, bearer tokens, and credential assignments. This is a defense-in-depth filter, not a guarantee that every secret can be detected; users must still inspect files before sharing.
- The generated task plan includes a reserved, hidden Markdown metadata marker containing the source context SHA-256. The public task response removes the marker from displayed plan text and exposes the digest separately.
- Task approval verifies the exact source context digest as well as user, GitHub destination, and full plan digest. Because the source digest marker is part of the stored plan, the existing plan SHA-256 and durable task approval bind the selected source snapshot without a new database migration. Execution preflight rechecks that same full plan digest, so the source binding carries forward into the existing execution authorization digest.
- Planner output cannot forge the reserved source-binding marker when no source was shared. A missing or changed source digest prevents approval.
- The source content is not persisted as a task artifact. Only the planner's resulting plan and its source digest binding are stored. The preview itself remains read-only and is cleared from the browser after successful source sharing.
- This phase does not activate workers, run code changes, write to GitHub, merge, or deploy. Provider generation remains limited to the existing selected planner profile and its existing Free-tier billing safeguards.