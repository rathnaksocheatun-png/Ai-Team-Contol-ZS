# Phase 98 — Secure Upload API and File Ownership

## Implemented contract

- Server-derived authenticated owner identity; no client-supplied owner ID is accepted.
- Allowlist PDF, DOCX, PPTX and a 50 MiB maximum.
- SHA-256 is recomputed over uploaded bytes and compared with the declared digest.
- Repository reservation must be owner-scoped and return a quarantined opaque file ID.
- Storage write delegates to Phase 97 encrypted private adapter.
- Stored receipt is checked before repository status is advanced.
- Storage failures are mapped to a sanitized public error and a safe failure marker is attempted.
- Metadata lookup is owner-scoped and never returns file bytes, storage keys, or URLs.
- Every accepted upload remains quarantined; processing is always false.

## Route security requirements

The HTTP route must require verified session authentication, same-origin checks, secure transport, and CSRF validation. Raw binary request streaming must enforce the byte limit while reading, reject unsupported content types, and abort oversized requests. The endpoint must not parse multipart fields or trust browser filenames as object keys. Per-user rate limiting, upload idempotency, audit events, and pending-write reconciliation are required before exposure.

## Not activated / not wired

The repository does not yet contain a durable PostgreSQL quarantine repository implementation for this API, and the production runtime does not inject the storage driver or encryption provider. Therefore the API factory is a tested orchestration contract only; the HTTP upload route remains unavailable (503). No actual upload, cloud storage, encryption provider, file parsing, AI processing, worker, public link, or deployment is enabled.

## Tests

Node built-in tests use in-memory fakes to verify owner binding, type/digest validation, quarantine-only behavior, metadata isolation, sanitized storage failure, and disabled activation. These do not validate a real database, HTTP upload streaming, provider ACL, or production cryptography.
