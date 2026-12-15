# Phase 97 — Secure Office Object Storage Adapter

## Implemented

- Provider-neutral adapter contract for private object storage.
- Accepts only PDF, DOCX, and PPTX metadata and bounded Uint8Array payloads (maximum 50 MiB).
- Computes SHA-256 over the exact plaintext bytes before encryption and compares it with the expected digest.
- Requires an injected private-bucket driver and authenticated envelope-encryption adapter.
- Uses owner-scoped opaque object keys under a quarantine namespace.
- Requires conditional create (no overwrite) on upload.
- Stores only safe metadata: owner, opaque file ID, source type, plaintext digest, key version, and encryption algorithm.
- Decrypts only through the injected envelope adapter and rechecks SHA-256 and size before returning plaintext.
- Deletes only an owner-scoped object key and requires explicit confirmation from the storage driver.
- Does not accept storage credentials, arbitrary bucket names, public URLs, or client-selected object paths.

## Security contract for concrete providers

The production driver must independently enforce:
- Private bucket/container ACL; public access blocked at account and bucket levels.
- TLS for all provider API requests.
- Conditional object creation and owner-scoped server-generated keys.
- Least-privilege service identity restricted to the quarantine prefix.
- No public or long-lived presigned URLs.
- Server-side request authorization before every operation.
- Durable object metadata and deletion audit records.
- Lifecycle policy and deletion reconciliation for failed or partial operations.

The envelope encryption adapter must use authenticated encryption (AEAD), unique nonces, associated data binding owner/file/type, key rotation, and a managed key service. Key material must never be stored in this repository or returned to browser clients. The test adapter uses deliberately non-production test transformation and is not cryptography.

## Explicit limitations

- This is an injectable adapter contract, not a configured cloud-storage provider.
- No concrete S3/R2/GCS/Azure/Railway volume driver or KMS integration is included.
- No database metadata store, upload/download HTTP route, signed URL, streaming transport, or retention scheduler is wired.
- The adapter accepts in-memory Uint8Array inputs; production upload must use streaming size enforcement and hash computation to avoid buffering large files.
- Physical deletion and retention guarantees depend on a real provider, versioning settings, backups, replication, and provider lifecycle configuration.
- The driver and crypto implementation must be independently reviewed and tested against real isolated infrastructure before production use.
- No file upload activation, parser access, AI calls, worker enablement, merge, deployment, or paid storage configuration is performed.

## Validation

Node built-in tests cover private-driver requirement, encryption contract, digest mismatch, conditional-create conflict, metadata ownership mismatch, corrupted plaintext, round-trip integrity, and deletion confirmation. These are adapter contract tests with an in-memory fake driver; they are not real cloud-storage or cryptographic validation.
