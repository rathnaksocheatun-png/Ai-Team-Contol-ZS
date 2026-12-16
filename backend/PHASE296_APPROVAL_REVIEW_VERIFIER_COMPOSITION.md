# Phase 296 — Compose server-verified approval review resolution

## Implemented

- Add a review-resolver adapter that accepts only an authenticated owner and a task UUID selector from the browser.
- Resolve the owner-scoped canonical change plan through the server-side GitHub task verifier.
- Ignore all browser-supplied account, repository, base commit, plan digest, manifest digest, expiry, and scope fields.
- Return only the trusted verifier's task/account/repository/base/digest/expiry fields.
- Allow the approval API to accept either an explicit trusted verifyReview callback or a server-side changePlanVerifier and compose the resolver automatically; ambiguous dual configuration is rejected.
- Add tests proving forged review fields are ignored and the stored challenge uses server-verified values.

## Safety boundary

- This composes the dependency-injected API only. Production runtime remains unwired until the real owner-scoped task store, canonical plan store, account store, and read-only GitHub App installation client are composed and reviewed together.
- No GitHub write APIs, provider calls, workers, branch creation, file writes, commits, merge, or deployment.
- Draft PR only.
