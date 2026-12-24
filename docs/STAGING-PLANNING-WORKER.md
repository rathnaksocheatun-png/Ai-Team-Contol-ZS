# Staging planning worker

The planning worker is a separate Railway service. It is deliberately not started by the web server.

## Safety defaults

- The worker exits unless `AI_PLANNING_WORKER_ENABLED=true`.
- A positive `AI_MONTHLY_BUDGET_MICROS` must be set explicitly. Missing or zero budget blocks provider calls.
- `AI_PROVIDER_PRICING_JSON` must contain the exact model identifier and trusted integer micro-USD-per-million-token rates for every enabled provider. Missing or mismatched pricing fails closed.
- Provider credentials are read from the owner's encrypted database records. Do not put provider API keys in source control or this worker's environment.
- The worker reserves the maximum estimated cost before each provider request and enforces a PostgreSQL-serialized owner-wide concurrency ceiling (default 1). Failed requests after calling a provider are conservatively settled at the reserved maximum. Successful requests are settled using returned token usage; missing, unattributed, or over-ceiling usage is not treated as a free call.
- Provider fallback follows `AI_PLANNER_PROVIDER_ORDER`. Reservations are serialized by owner and UTC calendar month against one aggregate per-user monthly budget (hard ceiling USD $1.00 = `1000000` micro-USD) shared across OpenAI, Anthropic, Google, DeepSeek, and xAI; provider-level rows are retained for accounting and reporting.
- The worker refuses to start when `NODE_ENV=production` or when `AI_PLANNING_WORKER_ENVIRONMENT` is not exactly `staging`.
- The worker only creates a plan for explicit user review. It does not execute code, write to GitHub, merge pull requests, or deploy.
- Lease duration is 240 seconds (`240000` ms) to accommodate up to five sequential provider attempts with 30-second timeouts without losing lease ownership mid-fallback.

## Railway Staging service

Create a separate Railway service from the same repository and Staging branch. Use the repository root and set the start command to:

```sh
node backend/workers/planning-worker-process.mjs
```

Use the same Staging PostgreSQL database and the same `CREDENTIAL_ENCRYPTION_KEY` as the Staging web service. Do not point this service at Production.

Set these variables only in the Staging worker service:

- `AI_PLANNING_WORKER_ENABLED=true`
- `AI_PLANNING_WORKER_ENVIRONMENT=staging` — a second explicit guard; the worker refuses to start without this exact value or when `NODE_ENV=production`.
- `AI_MONTHLY_BUDGET_MICROS` — a positive integer up to `1000000` (USD $1.00 maximum aggregate monthly reservation/spend per owner across all five providers). Values above `1000000` fail closed at startup and in the database usage store.
- `AI_PROVIDER_PRICING_JSON` — JSON object with exact provider model IDs and verified rates.
- `AI_MAX_CONCURRENT_PROVIDER_CALLS_PER_USER` — optional integer from 1 to 20; defaults to 1 and is enforced transactionally per owner across all providers. Example shape (replace all placeholders with verified values):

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

## PostgreSQL TLS configuration

Certificate verification is always enforced (`rejectUnauthorized: true`). Setting `DATABASE_SSL_REJECT_UNAUTHORIZED=false` or `DATABASE_SSL=disable` in `staging` or `production` fails closed.

If the managed PostgreSQL service uses a private or self-signed certificate chain (for example, Railway returning `self-signed certificate in certificate chain`), supply the provider's trusted CA certificate using one of:

- `DATABASE_SSL_CA` — inline PEM certificate string (escaped `\n` sequences are supported).
- `DATABASE_SSL_CA_FILE` — path to a PEM CA bundle file.
- `NODE_EXTRA_CA_CERTS` — standard Node.js CA bundle environment variable.

Optional:

- `AI_PLANNER_PROVIDER_ORDER=openai,anthropic,google,deepseek,xai`

The web service must have the matching `CREDENTIAL_ENCRYPTION_KEY`, `DATABASE_URL`, and GitHub OAuth configuration. Users add their own provider keys through the encrypted credential UI.

## Verification before enabling

1. Confirm the worker is connected to the Staging branch and Staging database with verified TLS (no `rejectUnauthorized: false`).
2. Verify the deployed Staging schema includes `aitcc_ai_usage_owner_budgets` and backfilled legacy provider totals.
3. Verify provider model identifiers and pricing independently.
4. Start with `AI_MONTHLY_BUDGET_MICROS=1000000` (or lower) and keep `executionEnabled=false` until explicit owner authorization.
5. Add a test user-owned provider key through the app; never paste keys into GitHub or chat.
6. Confirm a queued task becomes `awaiting_approval` and displays the version-bound plan with an expiry timestamp.
7. Confirm that attempts through a second provider are denied once the same owner's aggregate reserved + spent total reaches the configured cap.
8. Confirm no GitHub branch, commit, pull request, merge, or deployment is created by planning.
9. Keep Production worker disabled until Staging end-to-end checks are complete and explicitly authorized.
