# Phase 161 — Approved Execution Context and Single Billing Mode

Status: owner-scoped context loader and stricter assignment validation added; exact-head CI validation pending.

- Added a context loader that requires the exact claimed run, owner, worker lease, task, GitHub account/repository, plan digest, and unexpired matching approval.
- The loader retrieves the original task description and approved plan from PostgreSQL, verifies the plan digest, and returns no credentials or vault secret references.
- All four distinct AI roles must use four distinct provider vendors and one consistent explicit `free_tier` or `paid` mode. Unknown or mixed billing modes are rejected before execution.
- The persisted assignment list is compared with the claimed run to detect tampering or drift.
- Context loading is read-only and does not start provider calls, GitHub writes, or a worker.

The trusted GitHub repository-content reader and production prompt builder remain separate injected dependencies.
