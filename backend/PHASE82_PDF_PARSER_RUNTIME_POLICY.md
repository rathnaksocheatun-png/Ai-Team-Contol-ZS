# Phase 82 — PDF Parser Runtime Safety Policy

## Implemented
- Defines a bounded resource policy for a future isolated PDF parser.
- Requires network disabled, read-only runtime, no credentials, no host mounts, unprivileged execution, no child processes, and an ephemeral output quota.
- Sets hard ceilings: 50 MiB input, 500 pages, 1 GiB memory, 120 seconds CPU, 180 seconds wall time, and 20 MiB output.
- Validates a supervisor attestation for exact job/source identity, isolation controls, completion status, and resource usage.
- Any accepted supervisor result remains untrusted and must pass the existing PDF extraction contract and Admin review.

## Critical limitation
This phase does not create a container, sandbox, process supervisor, parser binary, renderer, OCR engine, upload endpoint, or storage layer. A boolean attestation is meaningful only when supplied by a separately trusted supervisor that actually enforces and measures the stated controls. Application code must never fabricate that attestation.

## Not enabled
- No new dependencies or external services.
- No file upload or raw PDF processing.
- No provider calls, learning-memory writes, worker activation, database migration, merge, or deployment.
