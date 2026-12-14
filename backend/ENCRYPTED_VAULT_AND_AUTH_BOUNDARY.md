# Phase 8 — encrypted vault and authentication boundary

## Included
- AES-256-GCM vault adapter with a fresh 96-bit IV per secret and authenticated additional data bound to user, provider, and secret reference.
- Trusted-principal helper that reads identity only from request.auth set by verified authentication middleware.
- Provider-profile metadata migration storing an opaque vault reference only.
- Tests for ciphertext-only storage, owner/provider isolation, tamper detection, key validation, and rejection of user-controlled identity.

## Master-key requirements
Supply VAULT_MASTER_KEY as canonical base64 for exactly 32 random bytes from a server-side secret manager. Never commit it, put it in browser code, paste it into chat, or log it. This initial adapter uses one active key and does not implement KMS envelope encryption or key rotation. The storage adapter must be durable, access-controlled, and store ciphertext records only. Tests use an in-memory fake store.

Do not use this module in production until independent security review, managed key lifecycle/rotation, durable storage, authentication middleware, TLS, CSRF/origin controls, rate limits, and audit logging are implemented.

## Authentication boundary
A real session/OAuth middleware must verify identity and set request.auth. No login, OAuth callback, session cookie, CSRF middleware, or public API endpoint is implemented. Do not trust userId from request body, query, or arbitrary headers.

## Not implemented
Production identity/session management, durable vault storage, KMS/key rotation, database adapter/migration execution, provider-profile HTTP routes, API-key form, provider verification, or real AI API calls. No real API keys are needed yet.
