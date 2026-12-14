import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createAIProviderExecutionPlan } from "./ai-provider-execution-plan.mjs";

const plan = "Approved task plan";
const planDigest = createHash("sha256").update(plan).digest("hex");
const task = { id: "task-1", userId: "user-1", status: "approved", plan, planDigest };
const profiles = [
  { id: "p-openai", providerId: "openai", model: "model-a", status: "ready", enabled: true },
  { id: "p-anthropic", providerId: "anthropic", model: "model-b", status: "ready", enabled: true },
  { id: "p-google", providerId: "google", model: "model-c", status: "ready", enabled: true },
  { id: "p-xai", providerId: "xai", model: "model-d", status: "ready", enabled: true }
];
const assignments = [
  { role: "planner", profileId: "p-openai", providerId: "openai", model: "model-a" },
  { role: "developer", profileId: "p-anthropic", providerId: "anthropic", model: "model-b" },
  { role: "reviewer", profileId: "p-google", providerId: "google", model: "model-c" },
  { role: "coordinator", profileId: "p-xai", providerId: "xai", model: "model-d" }
];
const run = { id: "run-1", taskId: task.id, userId: task.userId, status: "awaiting_execution_confirmation", planDigest, assignments };

test("creates ordered plan from persisted provider assignments without resolving credentials", () => {
  const result = createAIProviderExecutionPlan({ run, task, profiles });
  assert.deepEqual(result.stages.map(x => x.role), ["planner", "developer", "reviewer", "coordinator"]);
  assert.equal(result.stages[0].providerId, "openai");
  assert.equal(result.stages[3].providerId, "xai");
  assert.equal(result.mode, "plan_only");
  assert.equal(result.providerCallsEnabled, false);
  assert.equal(result.githubWritesEnabled, false);
  assert.equal(result.credentialsResolved, false);
  assert.equal(JSON.stringify(result).includes("secret"), false);
});

test("rejects task ownership, status, or approved plan digest changes", () => {
  assert.throws(() => createAIProviderExecutionPlan({ run, task: { ...task, userId: "other" }, profiles }), /ownership/);
  assert.throws(() => createAIProviderExecutionPlan({ run, task: { ...task, status: "draft" }, profiles }), /ownership/);
  assert.throws(() => createAIProviderExecutionPlan({ run, task: { ...task, plan: "changed" }, profiles }), /digest/);
  assert.throws(() => createAIProviderExecutionPlan({ run: { ...run, planDigest: "0".repeat(64) }, task, profiles }), /digest/);
});

test("rejects changed, disabled, unverified, or substituted provider assignments", () => {
  assert.throws(() => createAIProviderExecutionPlan({ run: { ...run, assignments: assignments.map((x,i) => i ? x : { ...x, model: "other-model" }) }, task, profiles }), /does no longer match|no longer matches/);
  assert.throws(() => createAIProviderExecutionPlan({ run, task, profiles: profiles.map((x,i) => i ? x : { ...x, enabled: false }) }), /unavailable/);
  assert.throws(() => createAIProviderExecutionPlan({ run, task, profiles: profiles.map((x,i) => i ? x : { ...x, status: "configured_unverified" }) }), /unavailable/);
});

test("rejects duplicate providers, profiles, and incomplete role assignments", () => {
  const duplicateProvider = assignments.map(x => ({ ...x }));
  duplicateProvider[1] = { ...duplicateProvider[1], providerId: "openai", profileId: "p-openai", model: "model-a" };
  assert.throws(() => createAIProviderExecutionPlan({ run: { ...run, assignments: duplicateProvider }, task, profiles }), /reused|different provider/);
  assert.throws(() => createAIProviderExecutionPlan({ run: { ...run, assignments: assignments.slice(0,3) }, task, profiles }), /four stored/);
});

test("rejects runs outside the confirmation-waiting state", () => {
  assert.throws(() => createAIProviderExecutionPlan({ run: { ...run, status: "queued" }, task, profiles }), /awaiting confirmation/);
});
