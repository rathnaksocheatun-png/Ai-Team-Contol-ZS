# Phase 11 — provider management API boundary

This phase adds a framework-neutral, dependency-injected API controller. It is deliberately not mounted on the current HTTP server: that server still exposes only GET /health because production session verification, PostgreSQL provisioning, durable vault storage, TLS termination, CSRF/origin policy, and rate limiting are not configured.

## Controller operations
- `list(request)`: list only the authenticated user's safe provider metadata.
- `add(request)`: store a provider credential through the credential service; response omits credential and vault reference.
- `replace(request)`: rotate a credential and reset the profile to `configured_unverified`.
- `remove(request)`: owner-scoped removal.
- `generate(request)`: load profiles for the authenticated owner and call only the explicitly selected, enabled, ready profile through the gateway.

Every operation derives ownership only from `request.auth.userId`, which must be attached by trusted verified-auth middleware. A body, query string, or arbitrary header cannot select the owner. Errors returned to callers are normalized and do not include provider error text or secrets.

## Important limitations
- The current `GET /health`-only server is unchanged; these controller functions are not live HTTP endpoints yet.
- Newly added/replaced credentials remain `configured_unverified`. No verification operation is exposed, and generation rejects unverified profiles. This avoids marking a key valid without a deliberate provider verification flow.
- Tests use fake vault/store/gateway dependencies. No real API keys or external provider calls are used.
- Production wiring must add verified login/session middleware, PostgreSQL and durable encrypted vault adapters, TLS, strict origin/CSRF protection, request-size limits, per-user rate/usage limits, audit events, and a provider verification workflow before enabling routes.
- Never put provider credentials in browser storage, URLs, logs, chat messages, or GitHub commits. Do not deploy or merge automatically.

## Phase 37: billing mode and manual provider switching
- Provider profile creation accepts `billingMode`: `unknown`, `free_tier`, or `paid`.
- Generation requests include `mode: "free" | "paid"` and a user-selected `profileId`.
- A mismatch is rejected before vault access or provider calls.
- Rate-limit/quota failures return a manual switch notice and eligible same-mode alternatives. No automatic provider switch is performed.
- The UI must display the selected provider, billing mode, and warning that a provider's free quota is not guaranteed or unlimited.
