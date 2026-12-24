import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { encryptProviderSecret } from "../backend/security/provider-secret-envelope.mjs";
import { createBudgetedPlanner } from "../backend/workers/budgeted-planner.mjs";

const key = Buffer.alloc(32, 7);
const pricing = {
  openai: { model: "model-test", inputMicrosPerMillionTokens: 1_000_000, outputMicrosPerMillionTokens: 1_000_000 },
  anthropic: { model: "claude-test", inputMicrosPerMillionTokens: 1_000_000, outputMicrosPerMillionTokens: 1_000_000 }
};
const planText = JSON.stringify({
  title: "Add a safe feature",
  summary: "Implement the requested feature without removing existing behavior.",
  steps: ["Review current architecture", "Implement the change", "Add tests"],
  files: [{ path: "src/feature.mjs", purpose: "Add the feature module" }],
  risks: ["Check backwards compatibility"]
});
function credential(ownerId, providerId) {
  return encryptProviderSecret({
    secret: "test-provider-secret-123", key, ownerId, providerId, credentialId: "default"
  });
}
function response(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    body: status >= 400 ? { cancel: async () => {} } : null,
    json: async () => body
  };
}
function usageStore({ allow = true } = {}) {
  const reservations = [], settlements = [];
  return {
    reservations, settlements,
    async reserve(input) {
      reservations.push(input);
      return allow ? { status: "reserved", reservedMicros: input.amountMicros } : null;
    },
    async settle(input) { settlements.push(input); return { status: "settled" }; }
  };
}
const task = {
  id: randomUUID(), ownerId: "owner-test", repository: "owner/repo",
  description: "Add a secure feature to the existing project.", planningAttempts: 1
};

test("budgeted planner decrypts the owner's key, reserves cost and settles measured usage", async () => {
  const store = usageStore();
  const planner = createBudgetedPlanner({
    credentialStore: { get: async () => credential(task.ownerId, "openai") },
    encryptionKey: key, usageStore: store, pricing, providerOrder: ["openai"],
    monthlyBudgetMicros: 100_000, now: () => new Date("2026-12-19T00:00:00Z"),
    makeId: randomUUID,
    fetchImpl: async (url, options) => {
      assert.match(url, /api.openai.com/);
      assert.match(options.headers.authorization, /^Bearer test-provider-secret/);
      const body = JSON.parse(options.body);
      assert.match(body.input, /owner\/repo/);
      return response({ output_text: planText, usage: { input_tokens: 10, output_tokens: 20 } });
    }
  });
  const plan = await planner(task);
  assert.equal(plan.title, "Add a safe feature");
  assert.equal(store.reservations.length, 1);
  assert.equal(store.settlements.length, 1);
  assert.equal(store.settlements[0].actualMicros, 30);
});

test("planner falls back to the next provider and conservatively settles a failed call", async () => {
  const store = usageStore();
  const envelopes = {
    openai: credential(task.ownerId, "openai"),
    anthropic: credential(task.ownerId, "anthropic")
  };
  let calls = 0;
  const planner = createBudgetedPlanner({
    credentialStore: { get: async (ownerId, providerId) => envelopes[providerId] },
    encryptionKey: key, usageStore: store, pricing, providerOrder: ["openai", "anthropic"],
    monthlyBudgetMicros: 100_000, now: () => new Date("2026-12-19T00:00:00Z"),
    fetchImpl: async url => {
      calls++;
      if (url.includes("api.openai.com")) return response({}, 429);
      return response({
        content: [{ type: "text", text: planText }],
        usage: { input_tokens: 10, output_tokens: 20 }
      });
    }
  });
  const plan = await planner(task);
  assert.equal(plan.title, "Add a safe feature");
  assert.equal(calls, 2);
  assert.equal(store.reservations.length, 2);
  assert.equal(store.settlements[0].actualMicros, store.reservations[0].amountMicros);
  assert.equal(store.settlements[1].actualMicros, 30);
});

test("planner never calls a provider when the budget reservation is denied", async () => {
  const store = usageStore({ allow: false });
  let calls = 0;
  const planner = createBudgetedPlanner({
    credentialStore: { get: async () => credential(task.ownerId, "openai") },
    encryptionKey: key, usageStore: store, pricing, providerOrder: ["openai"],
    monthlyBudgetMicros: 100_000, fetchImpl: async () => { calls++; throw new Error("must not run"); }
  });
  await assert.rejects(planner(task), /monthly AI budget/);
  assert.equal(calls, 0);
  assert.equal(store.reservations.length, 1);
  assert.equal(store.settlements.length, 0);
});

test("planner rejects zero budget and unsafe provider order at construction", () => {
  const base = {
    credentialStore: { get: async () => null }, encryptionKey: key,
    usageStore: usageStore(), pricing, providerOrder: ["openai"], monthlyBudgetMicros: 0
  };
  assert.throws(() => createBudgetedPlanner(base), /positive explicit monthly provider budget/);
  assert.throws(() => createBudgetedPlanner({ ...base, monthlyBudgetMicros: 1_000_001 }), /cannot exceed the \$1\.00/);
  assert.throws(() => createBudgetedPlanner({ ...base, monthlyBudgetMicros: 100, providerOrder: ["openai", "openai"] }), /unique, explicit provider order/);
});

test("planner uses deterministic UTC month boundaries and releases invalid reservations", async () => {
  const seenPeriods = [];
  const store = {
    async reserve(input) {
      seenPeriods.push(input.periodStart);
      return { status: "reserved", reservedMicros: input.amountMicros };
    },
    async settle() { return { status: "settled" }; }
  };
  const makePlanner = isoDate => createBudgetedPlanner({
    credentialStore: { get: async () => credential(task.ownerId, "openai") },
    encryptionKey: key, usageStore: store, pricing, providerOrder: ["openai"],
    monthlyBudgetMicros: 100_000, now: () => new Date(isoDate),
    fetchImpl: async () => response({ output_text: planText, usage: { input_tokens: 1, output_tokens: 1 } })
  });
  await makePlanner("2026-12-31T23:59:59Z")(task);
  await makePlanner("2027-01-01T00:00:00Z")(task);
  assert.deepEqual(seenPeriods, ["2026-12-01", "2027-01-01"]);

  const released = [];
  const badStore = {
    async reserve() { return { status: "reserved", reservedMicros: 1 }; },
    async settle() { throw new Error("must not settle"); },
    async release(input) { released.push(input.reservationId); return true; }
  };
  const badPlanner = createBudgetedPlanner({
    credentialStore: { get: async () => credential(task.ownerId, "openai") },
    encryptionKey: key, usageStore: badStore, pricing, providerOrder: ["openai"],
    monthlyBudgetMicros: 100_000, fetchImpl: async () => { throw new Error("must not fetch"); }
  });
  await assert.rejects(badPlanner(task), /could not be verified/);
  assert.equal(released.length, 1);
});
