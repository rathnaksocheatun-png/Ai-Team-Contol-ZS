import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { createConfiguredPostgresPool, createProviderCredentialStore } from "../storage/postgres.mjs";
import { createPostgresPlanningQueue } from "../storage/postgres-planning-queue.mjs";
import { createPostgresUsageStore } from "../storage/postgres-usage-store.mjs";
import { parseProviderPricingConfig, parseMonthlyBudgetMicros } from "../providers/cost-policy.mjs";
import { createBudgetedPlanner } from "./budgeted-planner.mjs";
import { runPlanningWorkerOnce } from "./planning-worker.mjs";

function parseEncryptionKey(value) {
  if (typeof value !== "string" || !value) throw new Error("CREDENTIAL_ENCRYPTION_KEY is required for the planning worker.");
  const key = Buffer.from(value, "base64");
  if (key.length !== 32 || key.toString("base64") !== value) throw new Error("CREDENTIAL_ENCRYPTION_KEY must be canonical base64 for exactly 32 random bytes.");
  return key;
}

function parseProviderOrder(value) {
  const providers = (value || "openai,anthropic,google,deepseek,xai").split(",").map(item => item.trim()).filter(Boolean);
  const allowed = new Set(["openai", "anthropic", "google", "deepseek", "xai"]);
  if (!providers.length || providers.some(item => !allowed.has(item)) || new Set(providers).size !== providers.length) {
    throw new Error("AI_PLANNER_PROVIDER_ORDER must contain unique supported provider IDs.");
  }
  return providers;
}

function parseMaxConcurrentProviderCalls(value) {
  const parsed = value === undefined ? 1 : Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 20) {
    throw new Error("AI_MAX_CONCURRENT_PROVIDER_CALLS_PER_USER must be an integer from 1 to 20.");
  }
  return parsed;
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export async function startPlanningWorker({ env = process.env, onError = () => {} } = {}) {
  if (env.AI_PLANNING_WORKER_ENABLED !== "true") {
    throw new Error("Planning worker is disabled. Set AI_PLANNING_WORKER_ENABLED=true only on a dedicated Staging worker service.");
  }
  if (env.AI_PLANNING_WORKER_ENVIRONMENT !== "staging") {
    throw new Error("Planning worker can run only when AI_PLANNING_WORKER_ENVIRONMENT=staging.");
  }
  const monthlyBudgetMicros = parseMonthlyBudgetMicros(env.AI_MONTHLY_BUDGET_MICROS ?? "0");
  if (monthlyBudgetMicros < 1) throw new Error("AI_MONTHLY_BUDGET_MICROS must be explicitly set above zero before provider calls can run.");
  if (!env.AI_PROVIDER_PRICING_JSON) throw new Error("AI_PROVIDER_PRICING_JSON is required; unknown model pricing fails closed.");
  const pricing = parseProviderPricingConfig(env.AI_PROVIDER_PRICING_JSON);
  if (Object.keys(pricing).length < 1) throw new Error("At least one exact provider model price is required.");
  for (const [providerId, rates] of Object.entries(pricing)) {
    if (rates.inputMicrosPerMillionTokens < 1 || rates.outputMicrosPerMillionTokens < 1) {
      throw new Error("Both input and output rates must be positive for provider " + providerId + ".");
    }
  }
  const providerOrder = parseProviderOrder(env.AI_PLANNER_PROVIDER_ORDER);
  const maxConcurrentProviderCalls = parseMaxConcurrentProviderCalls(env.AI_MAX_CONCURRENT_PROVIDER_CALLS_PER_USER);
  const encryptionKey = parseEncryptionKey(env.CREDENTIAL_ENCRYPTION_KEY);
  const pool = await createConfiguredPostgresPool({
    connectionString: env.DATABASE_URL,
    // Railway's default Postgres certificate is self-signed. Limit this opt-in
    // to the dedicated worker; private Railway traffic remains WireGuard-encrypted.
    sslRejectUnauthorized: env.DATABASE_SSL_REJECT_UNAUTHORIZED !== "false"
  });
  const queue = createPostgresPlanningQueue({ pool, leaseMs: 120_000, maxAttempts: 5 });
  const usageStore = createPostgresUsageStore({ pool });
  const credentialStore = createProviderCredentialStore({ pool });
  const planner = createBudgetedPlanner({
    credentialStore, encryptionKey, usageStore, pricing, providerOrder, monthlyBudgetMicros,
    maxConcurrentProviderCalls
  });
  const workerId = randomUUID();
  let stopping = false;
  const stop = () => { stopping = true; };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);

  try {
    while (!stopping) {
      try {
        const result = await runPlanningWorkerOnce({
          queue, planner, workerId,
          onError: async () => { await onError("A planning task failed; sensitive provider details were withheld."); }
        });
        await sleep(result.worked ? 250 : 1500);
      } catch {
        await onError("Planning worker encountered an internal error; sensitive details were withheld.");
        await sleep(3000);
      }
    }
  } finally {
    process.removeListener("SIGTERM", stop);
    process.removeListener("SIGINT", stop);
    await pool.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startPlanningWorker({
    onError: message => process.stderr.write(message + "\n")
  }).catch(error => {
    process.stderr.write((error.message || "Planning worker could not start.") + "\n");
    process.exitCode = 1;
  });
}
