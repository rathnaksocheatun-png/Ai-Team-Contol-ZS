# Phase 190 — GitHub Write Implementation Preflight

Status: implementation preflight completed; write capability remains intentionally disabled.

## Source inspected

The current `.github/workflows/ai-team.yml` on `phase-36-ai-provider-execution-integration` is a manually dispatched request-validation scaffold. It:
- accepts a target repository string, task description, and plan-approval boolean;
- validates owner/name syntax and non-empty task description;
- grants only `contents: read`;
- writes a workflow summary stating no AI API was called and no repository file was changed.

It does not select or bind a GitHub App installation/account ID, validate a repository ID against the selected account, pin a base commit SHA, create a branch, edit files, run project tests, or open a pull request.

The backend already contains:
- owner-bound GitHub account/repository selection APIs;
- source preview and approved source-context modules;
- execution-plan and durable approval/queue components;
- change validation and worker-runtime modules;
- Phase 178 regression tests that intentionally keep the GitHub Actions scaffold read-only.

The Phase 176 source audit explicitly records that the trusted repository content reader and approved prompt builder are not complete, and that GitHub branch/edit/test/PR automation is unimplemented.

## Preflight finding

It would be unsafe to turn the current workflow into a write-enabled workflow by simply changing `contents: read` to `contents: write`. The existing dispatch inputs do not carry the full identity, immutable baseline, approval digest, file manifest, or replay-resistant execution authorization required by the Phase 189 contract.

## Required implementation sequence

1. Add an owner-scoped request API that binds the manually selected GitHub account/installation, repository ID, base branch, and immutable base SHA.
2. Reuse the existing durable execution authorization and require a separate, unexpired, one-time execution approval bound to the plan digest and source-context digest.
3. Complete the trusted bounded repository reader and approved prompt builder. Repository content remains untrusted data and must not be broadcast to all AI roles.
4. Implement a GitHub write adapter with a narrow installation token, path allowlist, expected-blob-SHA checks, file/size limits, branch-only writes, and idempotent operation records.
5. Add sandboxed, allowlisted validation with bounded resources and no ambient GitHub credentials.
6. Open a Draft PR only after successful validation; preserve exact base/head SHAs and audit references.
7. Add negative authorization, concurrency, replay, cancellation, partial-failure, secret-detection, and sandbox tests.
8. Obtain independent security review and successful exact-head CI before any write path can be enabled.

## Blocking gates

- Dependency Review remains blocked by the previously observed GitHub API HTTP 403. It must be resolved at repository/app authorization level; do not skip or weaken the check.
- The repository was last verified public. Do not commit private user source material, provider credentials, or production secrets.
- Owner-side confirmation of GitHub security settings and the repository's intended visibility remains outstanding.
- No evidence in this preflight verifies production storage/KMS, a trusted source reader/prompt builder, or independent security review.

## Non-activation guarantee

This phase is an audit/documentation checkpoint only:
- no workflow permissions were expanded;
- no GitHub token or secret was accessed;
- no branch/file/commit/PR write automation was enabled in the product;
- no provider API calls or paid usage occurred;
- no persistent database migration was applied;
- worker and scheduler remain disabled;
- no merge, release, or deployment occurred.

## Exit criteria

The preflight is complete. Implementation is not authorized until the blocking gates are resolved and the Phase 189 acceptance tests are mapped to concrete backend modules and independently reviewed.
