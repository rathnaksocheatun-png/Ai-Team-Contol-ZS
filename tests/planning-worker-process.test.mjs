import test from "node:test";
import assert from "node:assert/strict";
import { startPlanningWorker } from "../backend/workers/planning-worker-process.mjs";

test("planning worker is disabled unless explicitly enabled", async () => {
  await assert.rejects(
    startPlanningWorker({ env: { AI_PLANNING_WORKER_ENABLED: "false" } }),
    /Planning worker is disabled/
  );
});

test("planning worker refuses to run outside the explicit Staging environment", async () => {
  await assert.rejects(
    startPlanningWorker({
      env: {
        AI_PLANNING_WORKER_ENABLED: "true",
        AI_PLANNING_WORKER_ENVIRONMENT: "production"
      }
    }),
    /only when AI_PLANNING_WORKER_ENVIRONMENT=staging/
  );
});

test("planning worker rejects zero provider pricing before connecting to storage", async () => {
  await assert.rejects(
    startPlanningWorker({
      env: {
        AI_PLANNING_WORKER_ENABLED: "true",
        AI_PLANNING_WORKER_ENVIRONMENT: "staging",
        AI_MONTHLY_BUDGET_MICROS: "1000000",
        AI_PROVIDER_PRICING_JSON: JSON.stringify({
          openai: { model: "model-test", inputMicrosPerMillionTokens: 0, outputMicrosPerMillionTokens: 0 }
        })
      }
    }),
    /rates must be positive/
  );
});

test("planning worker requires a positive explicit budget before connecting to storage", async () => {
  await assert.rejects(
    startPlanningWorker({
      env: {
        AI_PLANNING_WORKER_ENABLED: "true",
        AI_PLANNING_WORKER_ENVIRONMENT: "staging",
        AI_MONTHLY_BUDGET_MICROS: "0"
      }
    }),
    /must be explicitly set above zero/
  );
});

test("planning worker refuses NODE_ENV=production and budgets above $1.00", async () => {
  await assert.rejects(
    startPlanningWorker({
      env: {
        NODE_ENV: "production",
        AI_PLANNING_WORKER_ENABLED: "true",
        AI_PLANNING_WORKER_ENVIRONMENT: "staging",
        AI_MONTHLY_BUDGET_MICROS: "1000000"
      }
    }),
    /NODE_ENV=production/
  );
  await assert.rejects(
    startPlanningWorker({
      env: {
        AI_PLANNING_WORKER_ENABLED: "true",
        AI_PLANNING_WORKER_ENVIRONMENT: "staging",
        AI_MONTHLY_BUDGET_MICROS: "1000001"
      }
    }),
    /cannot exceed the \$1\.00/
  );
});

test("planning worker rejects insecure TLS overrides before connecting", async () => {
  const validKey = Buffer.alloc(32, 5).toString("base64");
  const baseEnv = {
    AI_PLANNING_WORKER_ENABLED: "true",
    AI_PLANNING_WORKER_ENVIRONMENT: "staging",
    AI_MONTHLY_BUDGET_MICROS: "1000000",
    AI_PROVIDER_PRICING_JSON: JSON.stringify({
      openai: { model: "model-test", inputMicrosPerMillionTokens: 1000, outputMicrosPerMillionTokens: 1000 }
    }),
    CREDENTIAL_ENCRYPTION_KEY: validKey,
    DATABASE_URL: "postgresql://user:pass@example.invalid:5432/db"
  };
  await assert.rejects(
    startPlanningWorker({ env: { ...baseEnv, DATABASE_SSL_REJECT_UNAUTHORIZED: "false" } }),
    /DATABASE_SSL_REJECT_UNAUTHORIZED=false.*not allowed/
  );
  await assert.rejects(
    startPlanningWorker({ env: { ...baseEnv, DATABASE_SSL: "disable" } }),
    /DATABASE_SSL=disable is not allowed in staging or production/
  );
});
