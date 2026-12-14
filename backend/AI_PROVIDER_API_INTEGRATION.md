# Phase 10 — AI provider API integration

## Supported fixed provider endpoints
- OpenAI: `https://api.openai.com/v1/chat/completions`
- Anthropic Claude: `https://api.anthropic.com/v1/messages`
- Google Gemini: `https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent`
- DeepSeek: `https://api.deepseek.com/chat/completions`

Provider endpoints are fixed in server-side adapters. No user-supplied base URL, proxy, or arbitrary host is accepted. Gemini credentials are sent in the `x-goog-api-key` header, not the URL.

## Components
- `ai-provider-adapters.mjs`: provider-specific request/response mapping and normalized safe error categories.
- `ai-provider-gateway.mjs`: selects an explicitly chosen, ready profile, resolves its credential from the vault, and passes it only to the selected backend adapter.
- Tests use mock fetch responses; no external requests or API keys are used.

## Request limits
Prompts are limited to 20,000 characters. Output tokens are limited to 1–8,192. The domain request has a timeout field; the hosting HTTP layer must enforce a real deadline and propagate an AbortSignal. Adapter cancellation is best-effort and does not claim that the remote provider stopped processing.

## Security
- Only a trusted authenticated backend should call the gateway.
- Profile must be enabled and in `ready` state before selection.
- Credential is resolved using authenticated user ID, provider ID, and opaque vault reference.
- Credentials are never included in normalized output, public profile objects, URLs, or normalized error messages.
- Never log authorization headers, raw request options, prompts, or provider response bodies.
- Do not silently fail over to another provider.
- Rate limits, per-user quotas, concurrency controls, and billing/spend controls must be enforced by the production orchestration layer.

## Not implemented
No HTTP routes, browser API-key form, live authentication, durable vault storage, key verification workflow, model catalog sync, retry queue, streaming UI, billing integration, or production deployment. This phase does not make real provider API calls until a trusted backend runtime, authentication, durable vault, and provider credential have been deliberately configured. Provider free quotas and model availability vary; do not assume API access is free.

## Tests
Run with Node.js 20+: `cd backend && npm test`. Tests are added but not executed by this repository-writing step.
