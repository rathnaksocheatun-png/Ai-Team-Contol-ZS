# Phase 7 — secure API credential management

## User controls
Add a personal connection for OpenAI, Claude, Gemini, or DeepSeek; select a model; verify; rotate/replace a key; disable/remove a connection; view safe status only. A saved key is never shown again.

## Credential flow
1. Require an authenticated session, owner authorization, CSRF/origin protections, TLS, strict body-size limits, and rate limits.
2. Validate provider allowlist and basic input bounds without echoing the submitted credential.
3. Send the credential directly to a trusted encrypted secret vault. Never persist plaintext in the application database.
4. Store only an opaque vault reference and non-secret profile metadata scoped to the authenticated user.
5. Return a safe profile projection; never return the credential or vault reference.
6. On rotation, store the new secret, update the profile, then delete the old secret. Reset verification. Flag old-secret cleanup failures for reconciliation.
7. On removal, disable first, delete the vault secret, then remove metadata. If deletion fails, keep the profile disabled and report cleanup pending.
8. Deleting the local copy does not revoke the provider-side key. Revoke it at the provider console if compromised.

## Vault and database
Use a managed secret manager or reviewed envelope encryption with KMS-backed key rotation. Separate development and production namespaces. Restrict reads to the provider-adapter service identity. Audit access, rotation, backup retention, deletion, and incidents. Never put credentials in logs, traces, analytics, prompts, browser storage, GitHub Actions, errors, or exports.

## Endpoint contract (design only)
- POST /api/provider-profiles — add, authenticated, safe metadata response.
- PUT /api/provider-profiles/:id/credential — rotate, owner-only.
- DELETE /api/provider-profiles/:id — disable, delete vault secret, remove metadata.
- GET /api/provider-profiles — current user's safe metadata only.
- POST /api/provider-profiles/:id/verify — bounded provider test after disclosing possible quota/cost.

Do not accept arbitrary provider URLs. All endpoints require authentication, authorization, CSRF protections where applicable, TLS, rate limits, strict content-type/body limits, and safe error mapping.

## Implementation limits
This phase adds a dependency-injected service contract and tests with a fake in-memory vault. It does not implement a production vault, authentication, database adapter, HTTP endpoints, provider verification, or actual API calls. The fake vault is test-only and must never store real credentials. Do not enter API keys yet.
