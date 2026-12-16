# Phase 297 — Display the exact server-verified approval manifest

## Implemented

- The read-only GitHub verifier returns the canonical file operations, proposed content digests, base content digests for updates, and bounded byte counts.
- The approval resolver carries only these server-verified manifest fields into the confirmation service.
- The confirmation service validates the full bounded manifest and returns it in the one-time challenge review alongside the task, repository, base commit, plan digest, manifest digest, scopes, and expiry.
- The review screen displays the server-returned challenge review, not just the initial preview. It lists each create/update operation, exact path, proposed digest, base digest where applicable, and byte count.
- The browser sends only the task ID when preparing a challenge; it does not submit approval metadata as authority.
- The final confirmation remains a separate explicit action and submits only the challenge ID and one-time token.
- UI uses textContent for all file paths and digest data; no source bytes or HTML are rendered.
- Added browser-side tests for server review replacement, exact file display, task-only prepare requests, one-time confirm payload, and malformed manifest rejection.

## Safety

- No source file contents are returned to the UI; only paths, operations, digests, and sizes.
- No GitHub writes, providers, workers, branch creation, commits, merge, or deployment.
- Production runtime remains unwired pending a separately reviewed end-to-end human approval and write-executor boundary.
- Draft PR only.
