# Staging planning worker

The planning worker is a separate Railway service. It is deliberately not started by the web server.

## Safety defaults

- The worker exits unless `AI_PLANNING_WORKER_ENABLED=true`.
- A positive `AI_MONTHLY_BUDGET_MICROS` must be set explicitly. Missing or zero budget blocks provider calls.
- `AI_PROVIDER_PRICING_JSON` must contain the exact model identifier and trusted integer micro-USD-per-million-token rates for every enabled provider. Missing or mismatched pricing fails closed.
- Provider credentials are read from the owner's encrypted database records. Do not put provider API keys in source control or this worker's environment.
- The worker reserves the maximum estimated cost before each provider request and enforces a PostgreSQL-serialized per-owner/per-provider concurrency ceiling (default 1). Failed requests are conservatively settled at the reserved maximum. Successful requests are settled using returned token usage; missing or over-ceiling usage is not treated as a free call.
- Provider fallback follows `AI_PLANNER_PROVIDER_ORDER`. Each provider has a separate per-user monthly budget record.
- The worker only creates a plan for explicit user review. It does not execute code, write to GitHub, merge pull requests, or deploy.

## Railway Staging service

Create a separate Railway service from the same repository and Staging branch. Use the repository root and set the start command to:

```sh
node backend/workers/planning-worker-process.mjs
```

Use the same Staging PostgreSQL database and the same `CREDENTIAL_ENCRYPTION_KEY` as the Staging web service. Do not point this service at Production.

Set these variables only in the Staging worker service:

- `AI_PLANNING_WORKER_ENABLED=true`
- `AI_PLANNING_WORKER_ENVIRONMENT=staging` — a second explicit guard; the worker refuses to start without this exact value.
- `AI_MONTHLY_BUDGET_MICROS` — a positive integer. One USD equals 1,000,000 micro-USD. This is a per-user, per-provider monthly ceiling, not a combined ceiling across providers.
- `AI_PROVIDER_PRICING_JSON` — JSON object with exact provider model IDs and verified rates.
- `AI_MAX_CONCURRENT_PROVIDER_CALLS_PER_USER` — optional integer from 1 to 20; defaults to 1 and is enforced transactionally per owner and provider. Example shape (replace all placeholders with verified values):

```json
{
  "openai": {
    "model": "EXACT_MODEL_ID",
    "inputMicrosPerMillionTokens": 0,
    "outputMicrosPerMillionTokens": 0
  }
}
```

The parser accepts zero for validation/testing, but the live worker refuses any configured provider with a zero input or output rate. Do not enable provider execution until both rates have been checked against the provider's current pricing page.

Optional:

- `AI_PLANNER_PROVIDER_ORDER=openai,anthropic,google,deepseek,xai`

The web service must have the matching `CREDENTIAL_ENCRYPTION_KEY`, `DATABASE_URL`, and GitHub OAuth configuration. Users add their own provider keys through the encrypted credential UI.

## Verification before enabling

1. Confirm the worker is connected to the Staging branch and Staging database.
2. Verify provider model identifiers and pricing independently.
3. Start with a deliberately small positive budget and one provider.
4. Add a test user-owned provider key through the app; never paste keys into GitHub or chat.
5. Confirm a queued task becomes `awaiting_approval` and displays the version-bound plan.
6. Confirm no GitHub branch, commit, pull request, merge, or deployment is created by planning.
7. Keep Production worker disabled until Staging end-to-end checks are complete.
