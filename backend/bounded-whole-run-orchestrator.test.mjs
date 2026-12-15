import test from "node:test";
import assert from "node:assert/strict";
import { createBoundedWholeRunOrchestrator } from "./bounded-whole-run-orchestrator.mjs";

function fixture({ pending = [], cancelAfterFirst = false, reconcileProviderAssignments = null } = {}) {
  const calls = [];
  const stages = [
    { stageId: "plan", sequenceNo: 1, role: "planner", status: "pending", maxAttempts: 3 },
    { stageId: "build", sequenceNo: 2, role: "developer", status: "pending", maxAttempts: 3 }
  ];
  let cancellationChecks = 0;
  const stageStore = {
    async renewStageAttemptLease() { return { leaseExpiresAt: new Date(Date.now() + 60000).toISOString() }; },
    async listForRun() { return stages.map(x => ({ ...x })); },
    async claimStageAttempt({ stageId, workerId, idempotencyKey }) {
      calls.push("claim:" + stageId);
      const stage = stages.find(x => x.stageId === stageId);
      stage.status = "running";
      return {
        id: "attempt-" + stageId + "-" + calls.filter(x => x.startsWith("claim:")).length,
        executionRunId: "run-1",
        userId: "owner-1",
        stageId,
        workerId,
        leaseToken: "lease-" + stageId,
        idempotencyKey,
        leaseExpiresAt: new Date(Date.now() + 60000).toISOString()
      };
    },
    async completeStageAttempt({ stageId }) {
      calls.push("complete:" + stageId);
      stages.find(x => x.stageId === stageId).status = "completed";
      return {};
    },
    async failStageAttempt({ stageId }) {
      calls.push("fail:" + stageId);
      stages.find(x => x.stageId === stageId).status = "failed";
      return {};
    },
    async cancelIncompleteStages() {
      calls.push("cancel-stages");
      for (const stage of stages) if (stage.status !== "completed") stage.status = "cancelled";
    }
  };
  const failoverStore = {
    async listPendingOutboxForRun() { calls.push("list-pending"); return pending; },
    async processOutboxEvent({ eventId }) {
      calls.push("process:" + eventId);
      return { status: "processed" };
    }
  };
  const queueStore = {
    async cancellationRequested() {
      cancellationChecks++;
      return cancelAfterFirst && cancellationChecks >= 4;
    }
  };
  const orchestrator = createBoundedWholeRunOrchestrator({
    stageStore, failoverStore, queueStore,
    loadContext: async () => ({ userId: "owner-1", executionRunId: "run-1" }),
    executeAttempt: async () => ({ status: "success", resultRef: "results/output", outputDigest: "a".repeat(64) }),\n    reconcileProviderAssignments,
    heartbeatIntervalMs: 1000,
    leaseMs: 2000
  });
  return { orchestrator, calls, stages, stageStore, failoverStore, queueStore };
}

const run = { id: "run-1", user_id: "owner-1", worker_id: "worker-1" };

test("whole-run orchestrator executes stages sequentially and returns success only after all complete", async () => {
  const { orchestrator, calls, stages } = fixture();
  const result = await orchestrator.execute({ run, signal: new AbortController().signal });
  assert.equal(result.status, "success");
  assert.equal(result.completedStageCount, 2);
  assert.deepEqual(stages.map(x => x.status), ["completed", "completed"]);
  assert.ok(calls.indexOf("complete:plan") < calls.indexOf("claim:build"));
});

test("pending failover outbox events are processed before any retry claim", async () => {
  const { orchestrator, calls } = fixture({
    pending: [{ eventId: "event-pending-1", role: "planner", stageId: "plan" }]
  });
  await orchestrator.execute({ run, signal: new AbortController().signal });
  assert.ok(calls.indexOf("process:event-pending-1") < calls.indexOf("claim:plan"));
});

test("a recorded failover event is processed before the same stage is claimed again", async () => {
  const { orchestrator, calls, stages } = fixture();
  let first = true;
  const replacement = createBoundedWholeRunOrchestrator({
    stageStore: {
      async renewStageAttemptLease() { return { leaseExpiresAt: new Date(Date.now() + 60000).toISOString() }; },
      async listForRun() { return stages.map(x => ({ ...x })); },
      async claimStageAttempt({ stageId, workerId, idempotencyKey }) {
        calls.push("claim:" + stageId);
        stages.find(x => x.stageId === stageId).status = "running";
        return { id: "attempt-" + stageId, executionRunId: "run-1", userId: "owner-1", stageId, workerId, leaseToken: "lease-" + stageId, idempotencyKey };
      },
      async completeStageAttempt({ stageId }) { calls.push("complete:" + stageId); stages.find(x => x.stageId === stageId).status = "completed"; },
      async failStageAttempt({ stageId }) { calls.push("fail:" + stageId); stages.find(x => x.stageId === stageId).status = "failed"; },
      async cancelIncompleteStages() {}
    },
    failoverStore: {
      async listPendingOutboxForRun() { return []; },
      async processOutboxEvent({ eventId }) { calls.push("process:" + eventId); return { status: "processed" }; }
    },
    queueStore: { async cancellationRequested() { return false; } },
    loadContext: async () => ({ userId: "owner-1", executionRunId: "run-1" }),
    executeAttempt: async ({ stage }) => {
      if (stage.stageId === "plan" && first) {
        first = false;
        stages.find(x => x.stageId === "plan").status = "failed";
        return { status: "failover_pending", eventId: "event-after-failure" };
      }
      return { status: "success", resultRef: "results/" + stage.stageId, outputDigest: "b".repeat(64) };
    },
    heartbeatIntervalMs: 1000,
    leaseMs: 2000
  });
  const result = await replacement.execute({ run, signal: new AbortController().signal });
  assert.equal(result.status, "success");
  assert.ok(calls.indexOf("process:event-after-failure") < calls.lastIndexOf("claim:plan"));
});

test("cancellation marks incomplete stages and prevents later stage execution", async () => {
  const { orchestrator, calls } = fixture({ cancelAfterFirst: true });
  await assert.rejects(
    orchestrator.execute({ run, signal: new AbortController().signal }),
    /run_cancelled/
  );
  assert.ok(calls.includes("cancel-stages"));
  assert.equal(calls.includes("claim:build"), false);
});

test("invalid stage output is terminally recorded and cannot complete the run", async () => {
  const base = fixture();
  const orchestrator = createBoundedWholeRunOrchestrator({
    stageStore: base.stageStore,
    failoverStore: base.failoverStore,
    queueStore: base.queueStore,
    loadContext: async () => ({ userId: "owner-1", executionRunId: "run-1" }),
    executeAttempt: async () => ({ status: "success", resultRef: "", outputDigest: "not-a-digest" }),
    heartbeatIntervalMs: 1000,
    leaseMs: 2000
  });
  await assert.rejects(
    orchestrator.execute({ run, signal: new AbortController().signal }),
    /did not pass/
  );
  assert.ok(base.calls.includes("fail:plan"));
  assert.equal(base.stages[0].status, "failed");
});


test("preferred provider recovery callback runs only after a durable stage checkpoint",async()=>{
 const calls=[];
 const {orchestrator}=fixture({reconcileProviderAssignments:async({stage})=>{calls.push("reconcile:"+stage.stageId);}});
 await orchestrator.execute({run,signal:new AbortController().signal});
 assert.deepEqual(calls,["reconcile:plan","reconcile:build"]);
});
