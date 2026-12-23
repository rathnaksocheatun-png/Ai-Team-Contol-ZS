# Staging planning worker

The planning worker is a separate Railway service. It is deliberately not started by the web server.

## Safety defaults

- The worker exits unless `AI_PLANNING_WORKER_ENABLED=true`.
- A positive `AI_MONTHLY_BUDGET_MICROS` must be set explicitly. Missing or zero budget blocks provider calls.
- `AI_PROVIDER_PRICING_JSON` must contain the exact model identifier and trusted integer micro-USD-per-million-token rates for every enabled provider. Missing or mismatched pricing fails closed.
- Provider credentials are read from the owner's encrypted database records. Do not put provider API keys in source control or this worker's environment.
- The worker reserves the maximum estimated cost before each provider request. Failed requests are conservatively settled at the reserved maximum. Successful requests are settled using returned token usage; missing or over-ceiling usage is not treated as a free call.
- Provider fallback follows `AI_PLANNER_PROVIDER_ORDER`. Reservations are serialized by owner and month against one aggregate per-user monthly budget shared across all providers; provider-level rows are retained for accounting and reporting.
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
- `AI_MONTHLY_BUDGET_MICROS` — a positive integer. One USD equals 1,000,000 micro-USD. This is the aggregate per-user monthly ceiling shared across OpenAI, Anthropic, Google, DeepSeek and xAI. The PostgreSQL owner-budget row is locked transactionally before every reservation, so concurrent provider requests cannot reserve beyond the shared cap. Existing provider-level accounting rows remain in place.
- `AI_PROVIDER_PRICING_JSON` — JSON object with exact provider model IDs and verified rates. Example shape (replace all placeholders with verified values):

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
3. Start with `AI_MONTHLY_BUDGET_MICROS=1000000` (USD $1 maximum aggregate monthly reservation/spend per owner) and one provider.
4. Add a test user-owned provider key through the app; never paste keys into GitHub or chat.
5. Confirm a queued task becomes `awaiting_approval` and displays the version-bound plan.
6. Confirm no GitHub branch, commit, pull request, merge, or deployment is created by planning.
7. Verify that attempts through a second provider are denied once the same owner's aggregate reserved + spent total reaches $1.
8. Keep Production worker disabled until Staging end-to-end checks are complete.
