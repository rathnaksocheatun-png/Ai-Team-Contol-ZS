# Phase 12 — provider verification and model selection

## What this phase adds
- A fixed-host model catalog client for OpenAI, Anthropic, Google Gemini, and DeepSeek.
- Credential verification through each provider's model-list endpoint, not an AI generation prompt.
- Owner-scoped controller operations to verify a saved provider, list available model IDs, and select a model.
- A profile becomes `ready` only when the selected model appears in the provider's returned catalog. Selecting a different model checks the catalog again.

## Security
- The API key is read from the server-side vault and sent only in the provider's expected HTTP header.
- Provider hosts are fixed; no arbitrary URL or proxy is accepted.
- Responses contain model IDs and verification state only, never credentials or vault references.
- Errors are normalized; provider response bodies and credentials are not returned.
- Every operation requires trusted `request.auth.userId` and owner-scoped profile lookup.

## Cost and limits
- Verification uses model-list metadata endpoints; it does not submit a generation prompt or request output tokens.
- Providers may apply their own access controls, rate limits, or policy changes to metadata endpoints. This is not a promise of free or unlimited API access.
- Model catalogs are capped at 100 IDs in this phase. The UI should show a refresh action and handle unavailable models.
- No automatic provider fallback or paid model selection is performed.

## Not yet enabled
These are controller/client modules only. The current HTTP server still exposes only `GET /health`; production login/session verification, durable PostgreSQL and vault configuration, TLS, CSRF/origin checks, rate limits, audit logging, and UI wiring remain prerequisites. No real provider API calls or API keys were used in tests. Tests are added but not executed in this repository-writing step.
