# Phase 96 — Private Office File Quarantine

## Scope

Phase 96 defines the metadata and access policy for private PDF, DOCX, and PPTX quarantine. It is a contract-only phase. It does not implement an upload endpoint or connect to object storage.

## Implemented

- Allowed source types: PDF, DOCX, PPTX.
- Maximum declared file size: 50 MiB.
- Server-generated opaque file and storage identifiers; client filenames are not stored by this policy.
- SHA-256 metadata format validation and owner binding.
- Default quarantine retention: 24 hours; maximum configurable retention: 7 days.
- Lifecycle states: quarantined, preflight_passed_quarantined, rejected, expired, deleted.
- A successful preliminary PDF preflight leaves the file quarantined and untrusted. It does not authorize parsing.
- Default-deny access policy:
  - Owner may read their own file bytes.
  - Admin may read metadata, not source bytes through this policy.
  - Other members cannot read source bytes.
  - Worker processing and member-media publication are denied.
- Deletion records a request only; it does not claim that object storage bytes were physically deleted.
- No file contents, original filenames, prompts, or credentials are placed in audit metadata by this module.

## Important limitations

- The module validates metadata contracts only. It does not calculate SHA-256, inspect actual file signatures, store bytes, encrypt objects, enforce access at a storage provider, or delete objects.
- `storageKey` is an opaque server-generated identifier, not a URL or a filesystem path.
- The 24-hour retention default is a policy proposal; production retention must be implemented and reviewed with the actual storage provider before uploads are enabled.
- The access decision is not a substitute for authenticated server-side session authorization. Callers must derive actor identity and role from trusted server context, never request-body fields.
- A preflight result remains untrusted. Isolated parser authorization, content extraction, malware scanning, and output validation remain separate requirements.

## Not enabled

- No upload API or frontend upload activation.
- No S3/R2/Railway volume or other object storage integration.
- No database migration applied or quarantine table added.
- No encryption-at-rest configuration or KMS integration.
- No physical retention/deletion scheduler.
- No parser access, worker enablement, AI provider calls, merge, deployment, or paid services.

## Next required work

Implement a provider-neutral private object-storage adapter contract, then a concrete storage integration only after selecting and reviewing the hosting/storage architecture. Add authenticated upload/download/delete routes, streaming size enforcement, digest computation over received bytes, server-side ownership checks, malware/content inspection, durable metadata and deletion jobs, and end-to-end tests against an isolated test bucket. Keep all file processing disabled until these controls are proven.
