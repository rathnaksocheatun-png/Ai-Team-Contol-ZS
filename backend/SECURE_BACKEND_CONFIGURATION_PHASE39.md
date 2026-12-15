# Phase 39 — Secure Backend Configuration Gate

## Purpose
Prepare a safe, auditable preflight for the production environment without provisioning services, accepting real credentials, or activating any integration.

## Configuration variables checked
- NODE_ENV must equal production.
- APP_ORIGIN must be an HTTPS origin without a path, query, or fragment.
- DATABASE_URL must use postgres:// or postgresql://.
- VAULT_MASTER_KEY must be canonical base64 encoding of exactly 32 bytes.
- SESSION_AUDIENCE must be present and within the configured length bound.
- OIDC_ISSUER must be HTTPS.
- OIDC_CLIENT_ID must be present and within the configured length bound.
- OIDC_CLIENT_SECRET must meet the configured length bounds.

## Safety properties
- The inspector returns only a status, count, and variable names that are missing or invalid. It never returns environment values.
- No configuration values are added to source control, GitHub Actions secrets, browser code, or logs.
- No database connection, OIDC handshake, provider request, vault initialization, or migration is performed.
- A passing static report is not a production readiness attestation. Separate checks must validate database TLS/connectivity, identity-provider metadata/signature validation, secure session cookies, CSRF controls, KMS/key lifecycle, rate limiting, audit logging, backups, and operational monitoring.
- Default server startup continues to keep provider, login, task, and execution integrations disabled. Worker remains disabled.
- No API keys should be pasted into chat or committed. Do not configure paid API access without adult review.

## Files
- production-runtime-configuration.mjs — static configuration inspector.
- production-runtime-configuration.test.mjs — validation and secret non-disclosure tests.
- README.md — clarifies liveness versus readiness and documents the configuration gate.

## Validation
CI will run the backend Node.js test suite. Do not merge or deploy this draft PR.
