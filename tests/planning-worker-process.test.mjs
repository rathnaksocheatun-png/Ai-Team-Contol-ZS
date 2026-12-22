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
