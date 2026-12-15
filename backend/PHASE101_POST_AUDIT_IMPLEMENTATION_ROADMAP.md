# Phase 101 — Post-Audit Implementation Roadmap

## Purpose
Phase 100 closed the initial design/audit roadmap. Phase 101 starts a separately scoped implementation program. It does not authorize merge, deployment, paid services, live credentials, worker activation, or production data migration.

## Non-negotiable release boundaries
- Keep PR #38 Draft and unmerged until all release blockers are closed and independently reviewed.
- Keep office-processing workers disabled.
- No Production deployment. Staging deployment requires its own reviewed workflow, protected branch, environment approvals, and explicit human authorization.
- Do not place API keys, OIDC secrets, GitHub App private keys, database URLs, Railway tokens, or storage credentials in source control, issues, prompts, or chat.
- Paid resources and account changes require the account owner and appropriate trusted-adult review.
- Never use real personal data in rehearsal; use disposable test identities and synthetic files.
- No migration is applied to a persistent environment without a reviewed rollback/restore plan and explicit approval.

## Ordered implementation gates

### Gate 0 — Baseline and CI stabilization (P0)
1. Freeze the target commit and capture branch/base/PR metadata.
2. Run the complete backend test suite on the exact head commit; resolve every failure.
3. Add/verify deterministic migration catalog checks and ensure every migration has a reviewed down/restore strategy where feasible.
4. Add CI coverage for all changed backend paths, security tests, dependency audit, and secret scanning.
5. Obtain an independent reviewer for the final diff.

Exit evidence: exact-head CI green, reproducible test report, no unreviewed diff, no secret findings.

### Gate 1 — Production runtime composition and identity (P0)
1. Create an explicit production entrypoint that composes the production runtime, database pool, OIDC exchange and maintained ID-token verification, TLS verification, and shared rate limiter.
2. Keep the ordinary development server separate; it must never masquerade as production readiness.
3. Add readiness checks for database connectivity, applied migration version, OIDC configuration, vault configuration, and required dependencies. Keep liveness and readiness separate.
4. Test the exact allowlist of three verified identities, one Admin and two Members; deny all other subjects and fail closed on malformed configuration.
5. Test session rotation/revocation, CSRF, origin checks, login rate limits, and cross-user isolation.
6. Use a disposable test environment first. Do not request or place production secrets in source control.

Exit evidence: integration tests with a real disposable PostgreSQL instance and a maintained OIDC test provider; security review of identity/session boundaries.

### Gate 2 — Database rehearsal and operational recovery (P1)
1. Provision a disposable PostgreSQL instance through an authorized account owner.
2. Apply migrations 001–019 only to the disposable instance.
3. Verify foreign keys, constraints, migration ordering/checksums, indexes, transaction rollback, and schema compatibility.
4. Run concurrency rehearsals for task queues, office-file reservation, storage receipt, delete, expiry, and reconciliation.
5. Exercise backup/restore and document recovery point/time objectives.
6. Only after a separate approval, plan any persistent environment migration.

Exit evidence: integration test logs, schema verification, backup restore evidence, and reviewed rollback plan.

### Gate 3 — Private file storage and upload lifecycle (P1)
1. Select a private object-store provider only after cost, region, privacy, retention, and account ownership review.
2. Implement a private driver with no public ACL, no public object URLs, strict opaque keys, bounded streaming, and safe error mapping.
3. Implement envelope encryption using a managed key service; document rotation and key-loss recovery.
4. Verify content length and SHA-256 against bytes actually stored; do not trust a caller-provided receipt alone.
5. Add authenticated streaming upload and owner-scoped download routes with MIME/signature checks, quotas, request cancellation, and rate limits.
6. Add a durable reconciler for ambiguous writes, deletion requests, expiry, and orphaned objects. Confirm physical deletion only after provider confirmation.
7. Add alerting for reconciliation backlog, failed deletes, storage capacity, and key-service errors.

Exit evidence: isolated integration tests against a non-production private bucket, encryption/key rotation review, cross-user authorization tests, and verified physical deletion.

### Gate 4 — Office parser/OCR sandbox and export authorization (P1)
1. Use isolated, resource-limited parser/OCR processes with no outbound network and read-only runtime.
2. Enforce file size, decompression, page, CPU, memory, and wall-clock limits.
3. Preserve source mapping and content inventory; compare original and output data before export.
4. Add durable, replay-resistant supervisor attestations and nonce storage.
5. Recheck output digest from stored bytes; enforce cancellation boundaries and independent export authorization.
6. Keep the worker disabled until all guard checks have test evidence and separate human approval.

Exit evidence: malicious-file corpus tests, sandbox escape review, replay/concurrency tests, preservation tests, and independent security sign-off.

### Gate 5 — AI task execution and provider governance (P1)
1. Implement a safe isolated workspace with per-task boundaries and strict filesystem/network allowlists.
2. Bind every run to the approved plan digest, selected GitHub account/repository, base branch, and task permissions.
3. Enforce cancellation, time/token/cost budgets, audit correlation IDs, and bounded retries.
4. Integrate same-mode provider failover only for classified rate-limit/quota conditions; never silently switch Free/Paid mode.
5. Ensure provider calls cannot merge pull requests or deploy; require human approval for each merge and Production deployment.
6. Add end-to-end tests using fake providers and disposable repositories before any live provider integration.

Exit evidence: adversarial tool-permission tests, prompt-injection tests, budget/failover tests, and full end-to-end audit.

### Gate 6 — Product journeys and UI integration (P1/P2)
1. Wire provider management, GitHub account selection, tasks, approvals, and live Limit Monitor to authenticated APIs.
2. Implement Design Slide processing only after the secure file pipeline and preservation validator are approved.
3. Implement Trend AI ingestion with Admin-only private instructions and member access restricted to explicitly approved media.
4. Keep all unimplemented controls visibly disabled; never present previews as working production features.
5. Test mobile accessibility, keyboard navigation, empty/error/loading states, and the Vanta Black/Neon Green design system.

Exit evidence: end-to-end journeys for Admin and Member, authorization tests, accessibility review, and truthful feature-status documentation.

### Gate 7 — Staging release readiness (separate authorization)
1. Establish a protected staging branch and reviewed CI-gated staging workflow.
2. Configure staging-only GitHub Environment secrets through the account owner; never store them in the repository.
3. Use synthetic data and non-production provider credentials/budgets.
4. Verify monitoring, incident response, rollback, and data deletion.
5. Require explicit human approval before enabling any worker or staging deployment.

Production remains out of scope until a separate production threat model, privacy review, independent security review, backup/restore rehearsal, and explicit human approval are complete.

## Current known state at Phase 100
- PR #38 is open and Draft; base is `phase-35-worker-runtime-integration`.
- The default `npm start` runs the basic server, not the production composition.
- Production runtime dependencies are not configured.
- Migrations 001–019 are source proposals; none is confirmed applied to a persistent database.
- No live PostgreSQL, private object store, managed encryption keys, OIDC provider configuration, GitHub Environment secrets, Railway project/service, or provider credentials are configured.
- Office upload is not mounted as a production HTTP route; parser/OCR and deletion reconciler are not operational.
- Office worker remains disabled.
- Design Slide and Trend AI are not operational end-to-end.
- The latest CI result must always be checked against the exact current head; prior runs do not validate later commits.

## Phase 101 completion criteria
Phase 101 is complete when this roadmap is reviewed and accepted as the execution order. Each implementation gate is a separate, reviewable change with tests and evidence. Completing this document does not mean any gate has passed or that the application is production-ready.
