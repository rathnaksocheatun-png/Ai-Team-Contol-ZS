# Phase 89 — Trusted Parser Supervisor Attestation

## Implemented
- Adds Ed25519 signature verification for a narrowly defined Office parser supervisor attestation.
- Binds signed claims to the exact job ID, source ID, original input SHA-256 digest, output digest, resource usage, and isolation claims.
- Requires a server-pinned Ed25519 public key, expected supervisor identity, and independently configured SHA-256 public-key fingerprint.
- Rejects malformed payloads, unknown/missing fields, wrong identity, invalid signatures, expired/overlong attestations, excessive resource claims, and missing isolation claims.
- Limits attestation validity to five minutes with a bounded clock-skew allowance.
- Returns an explicit status that the signed claims remain untrusted until durable nonce consumption and output digest rechecking.

## Trust boundaries and production requirements
- This module verifies a cryptographic signature; it does not prove that the supervisor measured the environment truthfully or that isolation controls were actually enforced.
- The supervisor private key must exist only in a hardened supervisor service or hardware-backed key store. Never place it in the web app, parser worker, repository, chat, or client configuration.
- The public key and expected fingerprint must be provisioned through trusted server configuration and rotated through an audited key-management process.
- The nonce must be consumed exactly once using a durable atomic uniqueness constraint. This module does not provide replay storage or concurrency protection.
- The server must independently re-read immutable input/output objects and recompute SHA-256 digests before accepting parser output.
- The supervisor must independently enforce network namespaces, read-only input, no credentials/host mounts, unprivileged execution, process termination, and hard CPU/memory/wall/output limits.
- Parser output still requires package, relationship, extraction, and content-preservation validation.
- No supervisor service, key store, sandbox, parser executable, object storage, database nonce table, upload route, worker queue, or runtime integration is implemented.
- Do not enable file uploads, parser workers, AI generation, preview, or export based on this contract alone.

## Validation
- Unit tests use ephemeral Ed25519 test keys and do not include production credentials or keys.
- Tests cover valid signatures, tampering, identity and digest mismatches, expiry, resource limits, isolation claims, and key configuration failures.
