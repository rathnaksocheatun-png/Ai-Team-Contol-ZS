import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createApprovedProviderExecutionHandler } from "./approved-provider-execution.mjs";

const plan = "Implement an accessible navigation menu.";
const planDigest = createHash("sha256").update(plan).digest("hex");
const task = { id: "task-1", userId: "user-1", status: "approved", plan, planDigest, githubAccountId: "acct-1", repositoryId: "repo-1", repositoryFullName: "owner/repo" };
const profiles = ["openai", "anthropic", "google", "deepseek"].map((providerId, i) => ({ id: "p" + i, providerId, model: "mock-model", status: "ready", enabled: true }));
const assignments = ["planner", "developer", "reviewer", "coordinator"].map((role, i) => ({ role, profileId: "p" + i, providerId: profiles[i].providerId, model: profiles[i].model }));
const run = { id: "run-1", user_id: "user-1", task_id: "task-1", plan_sha256: planDigest, assignments, status: "running", github_account_id: "acct-1", repository_id: "repo-1", repository_full_name: "owner/repo" };
const signal = () => new AbortController().signal;
function mockGateway(calls = []) {
  return { async generate(input) { calls.push(input); return { providerId: profiles.find(p => p.id === input.profileId).providerId, model: "mock-model", content: "Mock report", usage: null }; } };
}
function handler(overrides = {}) {
  return createApprovedProviderExecutionHandler({
    loadContext: async () => ({ task, profiles }),
    gateway: mockGateway(),
    enabled: true,
    ...overrides
  });
}

test("disabled by default and makes no context lookup or provider call", async () => {
  let loads = 0, calls = 0;
  const execute = createApprovedProviderExecutionHandler({ loadContext: async () => { loads++; }, gateway: { async generate() { calls++; } } });
  await assert.rejects(() => execute({ run, signal: signal() }), /provider_execution_disabled/);
  assert.equal(loads, 0);
  assert.equal(calls, 0);
});

test("uses owner-scoped stored task and profiles, then returns bounded review-only output", async () => {
  const calls = [], execute = handler({ gateway: mockGateway(calls) });
  const result = await execute({ run, signal: signal() });
  assert.equal(calls.length, 4);
  assert.equal(result.status, "review_ready");
  assert.equal(result.runId, run.id);
  assert.equal(result.reports.length, 3);
  assert.equal(result.githubWritesEnabled, false);
  assert.equal(result.executionSideEffects, false);
});

test("context loader receives only owner and task identifiers from the claim", async () => {
  let input;
  const execute = handler({ loadContext: async value => { input = value; return { task, profiles }; } });
  await execute({ run, signal: signal() });
  assert.deepEqual(input, { userId: "user-1", taskId: "task-1" });
});

test("rejects changed plan, destination, task owner, and stored assignment binding before provider calls", async () => {
  let calls = 0;
  const gateway = mockGateway();
  gateway.generate = async () => { calls++; return { content: "x" }; };
  for (const changed of [
    { task: { ...task, plan: "tampered" } },
    { task: { ...task, repositoryFullName: "other/repo" } },
    { task: { ...task, userId: "other-user" } },
    { profiles: profiles.map((p, i) => i === 0 ? { ...p, model: "changed-model" } : p) }
  ]) {
    const execute = handler({ gateway, loadContext: async () => ({ task: changed.task ?? task, profiles: changed.profiles ?? profiles }) });
    await assert.rejects(() => execute({ run, signal: signal() }));
  }
  const badRun = { ...run, assignments: assignments.map((a, i) => i === 0 ? { ...a, model: "substituted" } : a) };
  await assert.rejects(() => handler({ gateway })({ run: badRun, signal: signal() }));
  assert.equal(calls, 0);
});

test("rejects non-running claims and pre-cancelled runs without provider calls", async () => {
  let calls = 0;
  const gateway = { async generate() { calls++; } };
  await assert.rejects(() => handler({ gateway })({ run: { ...run, status: "queued" }, signal: signal() }), /execution_claim_invalid/);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(() => handler({ gateway })({ run, signal: controller.signal }), /execution_cancelled/);
  assert.equal(calls, 0);
});

test("rejects oversized plans and oversized provider output", async () => {
  const longTask = { ...task, plan: "x".repeat(6001), planDigest: createHash("sha256").update("x".repeat(6001)).digest("hex") };
  const longRun = { ...run, plan_sha256: longTask.planDigest };
  await assert.rejects(() => handler({ loadContext: async () => ({ task: longTask, profiles }) })({ run: longRun, signal: signal() }), /approved_plan_too_large/);
  const gateway = { async generate() { return { content: "x".repeat(17000), providerId: "mock", model: "mock" }; } };
  await assert.rejects(() => handler({ gateway })({ run, signal: signal() }), /empty or oversized result/);
});
