# Phase 13 — Provider dashboard UI

## Scope
Adds a responsive provider-management section to the web dashboard for OpenAI, Anthropic Claude, Google Gemini, and DeepSeek. The UI communicates the intended user flow: select provider, enter a key securely, verify it, select an available model, replace a key, or remove a provider.

## Deliberate safety boundary
This is a non-operational UI preview. Provider controls are disabled because the current HTTP server exposes only \`GET /health\`; the provider management and verification modules are controller modules and are not mounted as authenticated HTTP routes. Do not enter real API keys into this preview.

The browser must never persist provider credentials in localStorage, sessionStorage, IndexedDB, URLs, analytics, or logs. When enabled in a future phase, credentials must be submitted only to authenticated same-origin HTTPS endpoints, processed on the server, stored in a durable encrypted vault, and never returned in API responses. Clear password inputs immediately after submission. Provider/model names from API responses must be rendered as text, not HTML.

## Future endpoint integration contract
The UI is designed for these future operations, which are not currently available:
- List the authenticated user's provider profiles.
- Add a provider credential.
- Verify a saved provider credential and retrieve its available model IDs.
- Select a model only after checking it against that provider's live catalog.
- Replace/rotate a credential and remove a provider.
All operations must be scoped to the authenticated user. Provider selection must be explicit; no automatic provider/account switching.

## Verification status
- No real API keys entered or used.
- No live provider requests or billing.
- No credentials stored in the browser.
- No authentication, database, vault, or HTTP route wiring added in this phase.
- No deployment performed. Human approval remains required for PR merge and deployment.
