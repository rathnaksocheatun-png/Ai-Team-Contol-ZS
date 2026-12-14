# Phase 25 — GitHub App runtime and connection API

Adds an injected adapter boundary for a maintained GitHub App SDK, authenticated HTTP endpoints for installation start/callback, account listing, repository listing and disconnect, and focused tests.

Endpoints:
- GET /api/github/connect — authenticated; creates short-lived one-time state and HttpOnly browser-binding cookie.
- GET /api/github/callback — authenticated; consumes browser-bound state and validates installation metadata through the configured App SDK inspector.
- GET /api/github/accounts — lists only the signed-in user's accounts.
- GET /api/github/accounts/:accountId/repositories — lists repositories through the explicitly selected account's installation.
- DELETE /api/github/accounts/:accountId — owner-scoped disconnect.

Activation boundary: no App slug, App ID, private key, webhook secret, installation token, OAuth credential or live SDK package is included. The host must inject maintained SDK-backed client factories and configure secrets privately. The inspector must validate that the installation belongs to this exact App. Installation tokens must remain server-side and short-lived.

The production runtime enables these routes only when GITHUB_APP_SLUG and both SDK factories are supplied. Live connectivity still requires real GitHub App configuration, database migrations 001–006, HTTPS, auth, origin controls and rate limiting. This phase does not authorize AI task execution, merge or deployment.
