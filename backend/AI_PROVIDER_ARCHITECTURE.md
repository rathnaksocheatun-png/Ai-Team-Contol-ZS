# Phase 6 — user-managed AI provider architecture

## User experience
Users will be able to add their own provider connection, choose a model, test it, set a default, disable or remove it, and switch providers without editing code. The workspace accepts one prompt and the server turns it into a reviewed task plan before repository work starts.

Supported provider families: OpenAI, Anthropic Claude, Google Gemini, and DeepSeek. Provider/model availability and free quotas vary and can change.

## Credential security
1. The authenticated browser sends a credential only over TLS to a dedicated backend enrollment endpoint.
2. The backend stores it in an encrypted secret vault. The database stores only an opaque vault reference and safe metadata.
3. Never return API keys or vault references to the browser. Public serializers omit all credential material.
4. Never store credentials in Git, HTML, JavaScript bundles, localStorage, prompts, task events, analytics, or GitHub Actions logs.
5. Support credential replacement and revocation. Report failures to delete a secret; do not silently claim it was removed.
6. Provider URLs are fixed inside trusted adapters. Do not accept arbitrary user-supplied base URLs.
7. Enforce per-user rate limits, prompt/output limits, timeouts, concurrency limits, and server-side budget caps.
8. Avoid logging raw prompts and provider response bodies. Log safe request IDs, provider IDs, timing, outcome categories, and usage totals when available.

## Profile lifecycle
not_configured -> configured_unverified -> ready
Other states: disabled and error. A profile cannot be selected until a minimal backend verification succeeds. Explain possible provider-side charges or quota use before verification. Switching is explicit; never silently fail over to another provider.

## Common adapter contract
Each adapter receives a server-side profile, a vault reference resolved only in the trusted backend, a normalized prompt request, a timeout, a cancellation signal, and a task ID. It returns normalized content, provider/model IDs, usage metadata when available, and a normalized error category. Adapters implement provider-specific authentication, model mapping, request/response validation, retries, rate-limit handling, and usage parsing. Cancellation of remote work is best-effort and must not be reported successful until confirmed.

## One-prompt workflow
1. User manually selects the GitHub account and repository for this run.
2. User pastes one task prompt.
3. Planner proposes a plan and expected file/action list.
4. User approves the complete plan once.
5. Orchestrator runs configured AI stages using the user's explicitly selected provider profiles.
6. Each stage receives only necessary context; outputs are validated before handoff.
7. A coding worker may edit a branch and run tests only after approval.
8. Worker creates a draft pull request. User alone approves merge and deployment.
9. Stop scheduling stages when complete; request cancellation for active work and report whether it was confirmed.

## Selection and cost controls
Users may select one provider for the task or choose a provider/model per AI role. If a provider is unavailable, pause and ask the user to choose another configured provider. Do not silently switch. Do not promise unlimited free usage or that all providers offer free API access. Enforce server-side token, concurrency, and spending limits where supported. Paid billing requires appropriate adult review for this teen user's account.

## Implementation status
This phase adds a provider-neutral contract and tests only. It does not connect to external AI APIs, collect keys, implement login, encrypt/store secrets, provision a vault, or execute prompts. Do not enter API keys yet. Those steps follow authentication, secure secret storage, and provider-specific adapter implementation and review.

## User-controlled free and paid modes (Phase 37)
- Each saved provider profile has a declared billing mode: `unknown`, `free_tier`, or `paid`. Existing profiles remain `unknown` until their owner classifies them.
- A generation request must explicitly choose `free` or `paid`; the selected profile must match that mode.
- Free-tier labels are user declarations, not proof that a provider will never charge. Provider quota, account billing settings, and free allowances are controlled by each provider and can change. Do not promise unlimited free use.
- When a provider reports a limit, return same-mode ready alternatives and require the user to choose one. Never silently fail over to a paid provider.
- Paid mode must be explicitly selected. Paid API credentials and billing require adult review for this teen user's account.
