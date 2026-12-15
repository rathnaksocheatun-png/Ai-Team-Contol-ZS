# Phase 187 — Source Browser Advanced UX & Reliability

## Scope
Improve the Phase 186 read-only GitHub source browser without changing source-preview or provider-consent boundaries.

## Changes
- Replaced the plain folder path with accessible breadcrumb navigation. Users can return directly to the repository root or any parent folder while retaining the same immutable commit reference.
- Added a persistent selected-file tray. It displays every selected path and byte size even when the user navigates to a different folder.
- Added per-file removal controls. Removing a file updates the current folder checkbox when visible, clears any prior source preview and sharing consent, and recalculates count/byte limits.
- Added explicit loading feedback and `aria-busy` state while a folder is loading; stale asynchronous responses remain ignored using the request sequence guard.
- Added accessible labels and live regions for folder navigation, current location, selected files, and removal actions.
- Hardened the browser client to validate the immutable SHA, requested folder identity, entry count, immediate-child paths, entry names/types, and file-size bounds before returning metadata to the UI.
- Added client tests for malformed responses, out-of-folder entries, unsafe paths, oversized files/directories, malformed SHA values, and actionable HTTP error messages.

## Preserved boundaries
- Folder browsing remains authenticated, same-origin, read-only, and no-store.
- Browsing still returns only file metadata, never file contents.
- The 12-file / 32 KiB-per-file / 128 KiB-total limits remain in place.
- Preview consent and separate planner-sharing consent remain independent.
- No source is sent to an AI provider by browsing or by selecting files.
- No GitHub writes, branch creation, commits, pull requests, merges, deployments, worker activation, scheduler activation, or persistent database migrations are introduced.

## Validation
The final commit must pass frontend syntax checks, browser-client tests, backend unit tests, PostgreSQL integration tests, and CodeQL. Dependency Review must remain enabled; its existing GitHub Dependency Review API HTTP 403 is a repository configuration/authorization issue and must not be bypassed.

## Remaining production verification
The configured GitHub App installation and SDK methods still require validation in the intended private deployment environment. No claim of production SDK connectivity is made by local/unit tests.
