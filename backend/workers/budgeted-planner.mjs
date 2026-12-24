import { randomUUID } from "node:crypto";
import { decryptProviderSecret } from "../security/provider-secret-envelope.mjs";
import { callAIProvider } from "../providers/adapters.mjs";
import {
  MAX_MONTHLY_BUDGET_MICROS,
  calculateProviderUsageCost,
  estimateMaximumProviderCost
} from "../providers/cost-policy.mjs";

const PROVIDERS = new Set(["openai", "anthropic", "google", "deepseek", "xai"]);
const MAX_OUTPUT_TOKENS = 4096;

function monthStart(now) {
  const date = now();
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) throw new TypeError("A valid clock is required.");
  return date.getUTCFullYear() + "-" + String(date.getUTCMonth() + 1).padStart(2, "0") + "-01";
}

function buildPrompt(task) {
  const prompt = [
    "You are the planning coordinator for AI Team Control Center.",
    "Create a safe, reviewable implementation plan only. Do not write code, execute commands, access networks, or claim work has been performed.",
    "Return exactly one JSON object and no Markdown fences, with this schema:",
    '{"title":"short title","summary":"short summary","steps":["step"],"files":[{"path":"relative/path","purpose":"why it changes"}],"risks":["risk"]}',
    "Rules: 1-20 steps; 1-50 files; paths must be relative and must not contain '.', '..', '.git', or .github/workflows; do not request secrets; preserve existing functionality; include tests and security review.",
    "Repository: " + task.repository,
    "User request:",
    task.description
  ].join("\n");
  if (Buffer.byteLength(prompt, "utf8") > 16 * 1024) throw new TypeError("The planning prompt exceeds the provider input limit.");
  return prompt;
}

function validatePlan(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("The AI planner did not return a JSON plan.");
  const textField = (field, max) => {
    if (typeof value[field] !== "string" || !value[field].trim() || value[field].length > max) {
      throw new Error("The AI planner returned an invalid " + field + " field.");
    }
    return value[field].trim();
  };
  if (!Array.isArray(value.steps) || value.steps.length < 1 || value.steps.length > 20 ||
      value.steps.some(step => typeof step !== "string" || !step.trim() || step.length > 500)) {
    throw new Error("The AI planner returned invalid implementation steps.");
  }
  if (!Array.isArray(value.files) || value.files.length < 1 || value.files.length > 50) {
    throw new Error("The AI planner returned an invalid file list.");
  }
  const seen = new Set();
  const files = value.files.map(file => {
    if (!file || typeof file.path !== "string" || typeof file.purpose !== "string" ||
        !file.purpose.trim() || file.purpose.length > 500) throw new Error("The AI planner returned an invalid file entry.");
    const path = file.path;
    const parts = path.split("/");
    if (path.length > 240 || path.startsWith("/") || path.includes("\\") ||
        parts.some(part => !part || part === "." || part === ".." || part.toLowerCase() === ".git") ||
        parts.some(part => part.toLowerCase() === ".github") ||
        /[\u0000-\u001f\u007f]/.test(path) || seen.has(path)) {
      throw new Error("The AI planner returned an unsafe or duplicate file path.");
    }
    seen.add(path);
    return Object.freeze({ path, purpose: file.purpose.trim() });
  });
  const risks = value.risks === undefined ? [] : value.risks;
  if (!Array.isArray(risks) || risks.length > 20 ||
      risks.some(risk => typeof risk !== "string" || risk.length > 500)) {
    throw new Error("The AI planner returned invalid risk notes.");
  }
  return Object.freeze({
    title: textField("title", 120),
    summary: textField("summary", 4000),
    steps: Object.freeze(value.steps.map(step => step.trim())),
    files: Object.freeze(files),
    risks: Object.freeze(risks.map(risk => risk.trim()))
  });
}

export function createBudgetedPlanner({
  credentialStore,
  encryptionKey,
  usageStore,
  pricing,
  providerOrder,
  monthlyBudgetMicros,
  maxConcurrentProviderCalls = 1,
  fetchImpl = fetch,
  now = () => new Date(),
  makeId = randomUUID
}) {
  if (!credentialStore || typeof credentialStore.get !== "function" ||
      !usageStore || typeof usageStore.reserve !== "function" ||
      typeof usageStore.settle !== "function") {
    throw new TypeError("Encrypted credential and durable usage stores are required.");
  }
  if (!Buffer.isBuffer(encryptionKey) || encryptionKey.length !== 32) throw new TypeError("A 32-byte credential encryption key is required.");
  if (!pricing || typeof pricing !== "object") throw new TypeError("Trusted provider pricing is required.");
  if (!Array.isArray(providerOrder) || providerOrder.length < 1 ||
      providerOrder.some(id => !PROVIDERS.has(id)) || new Set(providerOrder).size !== providerOrder.length) {
    throw new TypeError("A unique, explicit provider order is required.");
  }
  if (!Number.isSafeInteger(monthlyBudgetMicros) || monthlyBudgetMicros < 1) {
    throw new TypeError("A positive explicit monthly provider budget is required; zero keeps execution disabled.");
  }
  if (monthlyBudgetMicros > MAX_MONTHLY_BUDGET_MICROS) {
    throw new RangeError("monthlyBudgetMicros cannot exceed the $1.00 (1000000 micro-USD) monthly aggregate ceiling.");
  }
  if (!Number.isSafeInteger(maxConcurrentProviderCalls) || maxConcurrentProviderCalls < 1 || maxConcurrentProviderCalls > 20) {
    throw new TypeError("maxConcurrentProviderCalls must be an integer between 1 and 20.");
  }
  if (typeof fetchImpl !== "function" || typeof now !== "function" || typeof makeId !== "function") {
    throw new TypeError("Valid provider, clock and ID adapters are required.");
  }

  return async function planTask(task) {
    if (!task || typeof task.ownerId !== "string" || !task.ownerId ||
        typeof task.repository !== "string" || typeof task.description !== "string") {
      throw new TypeError("An owner-scoped queued task is required.");
    }
    const prompt = buildPrompt(task);
    const periodStart = monthStart(now);
    let budgetBlocked = false;
    let credentialFound = false;
    let lastProviderError = null;

    for (const providerId of providerOrder) {
      const modelPricing = pricing[providerId];
      if (!modelPricing) continue;
      const envelope = await credentialStore.get(task.ownerId, providerId, "default");
      if (!envelope) continue;
      let apiKey;
      try {
        apiKey = decryptProviderSecret({
          envelope, key: encryptionKey, ownerId: task.ownerId,
          providerId, credentialId: "default"
        });
      } catch {
        continue;
      }
      credentialFound = true;
      const reservedMicros = estimateMaximumProviderCost({
        providerId, model: modelPricing.model,
        promptBytes: Buffer.byteLength(prompt, "utf8"),
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        pricing: modelPricing
      });
      const reservationId = makeId();
      const reservation = await usageStore.reserve({
        ownerId: task.ownerId, providerId, periodStart,
        budgetMicros: monthlyBudgetMicros,
        amountMicros: reservedMicros, reservationId,
        maxConcurrent: maxConcurrentProviderCalls
      });
      if (!reservation) {
        budgetBlocked = true;
        continue;
      }
      if (reservation.status !== "reserved" || reservation.reservedMicros !== reservedMicros) {
        if (typeof usageStore.release === "function") {
          await usageStore.release({ reservationId }).catch(() => {});
        }
        throw new Error("Provider usage reservation could not be verified.");
      }

      let response;
      try {
        response = await callAIProvider({
          providerId, apiKey, model: modelPricing.model, prompt, fetchImpl
        });
      } catch {
        await usageStore.settle({ reservationId, actualMicros: reservedMicros });
        lastProviderError = providerId;
        continue;
      }

      const actualMicros = calculateProviderUsageCost({ usage: response.usage, pricing: modelPricing });
      if (actualMicros === null || actualMicros > reservedMicros) {
        await usageStore.settle({ reservationId, actualMicros: reservedMicros });
        lastProviderError = providerId;
        continue;
      }
      await usageStore.settle({ reservationId, actualMicros });
      try {
        const parsed = JSON.parse(response.text);
        return validatePlan(parsed);
      } catch {
        lastProviderError = providerId;
      }
    }

    if (!credentialFound) throw new Error("No usable encrypted AI provider credential and trusted model pricing are configured for this user.");
    if (budgetBlocked) throw new Error("The configured monthly AI budget does not have enough remaining capacity for a safe provider reservation.");
    throw new Error("No configured AI provider produced a valid plan. Last attempted provider: " + (lastProviderError ?? "none") + ".");
  };
}
