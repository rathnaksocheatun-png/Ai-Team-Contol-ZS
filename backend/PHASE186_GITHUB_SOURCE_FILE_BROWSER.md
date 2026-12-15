# Phase 186 — GitHub Source File Browser

## Scope
Phase 186 replaces manual repository commit/path entry in Build with an authenticated, read-only folder browser. The user still chooses the GitHub account and repository for each task.

## Implementation
- Added `createGitHubSourceBrowserApi()` and a same-origin authenticated GET route:
  `/api/github/accounts/:accountId/repositories/:repositoryId/source-browser`.
- The API revalidates account ownership, revocation state, and repository membership through the selected GitHub App installation on every browse request.
- The initial root request resolves the selected repository's default branch to an immutable commit SHA. Folder navigation sends that SHA back and remains pinned to the same snapshot; it does not follow a moving branch head.
- Added read-only GitHub App adapter methods for default-branch resolution and directory listing. No GitHub write methods were added.
- Folder listings return only bounded metadata (name, relative path, type, and file size). They never return source file contents.
- Directories are capped at 200 entries per request. Symlinks, submodules, unsafe paths, credential directories, unsupported extensions, empty/oversized source files are omitted or rejected.
- The Build UI supports folder navigation, parent-folder navigation, a selected-file list, and live limits of 12 files / 32 KiB per file / 128 KiB total.
- Existing Phase 184 preview acknowledgement and Phase 185 independent provider-sharing acknowledgement remain separate. Browsing only reads names and sizes; preview reads only explicitly selected files; planner sharing occurs only after its separate consent and server-side digest revalidation.
- The selected file paths are submitted to the existing bounded source-preview API. Source preview is not executed as HTML or code.

## Security boundaries
- GET browse requests require authenticated same-origin HTTPS transport and a shared rate limiter.
- Responses retain `Cache-Control: no-store`.
- Account, repository, and folder paths are revalidated server-side; client-side path validation is convenience only.
- Folder navigation stays pinned to the first resolved immutable commit SHA.
- The browser does not expose tokens, credentials, private keys, or GitHub installation details.
- No repository contents are sent to any AI provider by browsing. No GitHub writes, commits, branches, PRs, or deployments are performed by this phase.

## Validation required
- Backend unit tests cover owner/revocation checks, repository authorization, immutable commit pinning, directory bounds, unsafe paths, symlink/submodule exclusion, and fail-closed adapter behavior.
- Adapter tests cover read-only branch and directory SDK calls.
- HTTP tests cover same-origin authentication, rate limiting, no-store response headers, and cross-origin rejection.
- Browser-client tests cover same-origin GET behavior, commit pinning, and unsafe path rejection.
- CI must validate the exact final head. No tests are claimed as passed until the corresponding exact-head workflow results are available.

## Remaining gates
- GitHub SDK method availability and installation permission behavior must be verified in the configured private production environment.
- Directory listings above 200 entries are deliberately rejected; this implementation does not paginate GitHub directory contents.
- Repository source sharing remains opt-in and limited to the selected Planner request.
- Worker/scheduler remain disabled. No live provider execution, paid usage, persistent migration, GitHub write execution, merge, or deployment is enabled.
- Dependency Review's existing GitHub API 403 remains a separate repository configuration/authorization blocker and must not be bypassed.
