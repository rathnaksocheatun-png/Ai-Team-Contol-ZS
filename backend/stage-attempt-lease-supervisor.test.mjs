import test from "node:test";
import assert from "node:assert/strict";
import { createStageAttemptLeaseSupervisor } from "./stage-attempt-lease-supervisor.mjs";

const attempt = Object.freeze({
  executionRunId: "run-id",
  userId: "owner-id",
  stageId: "stage-1",
  id: "attempt-id",
  workerId: "worker-1",
  leaseToken: "fencing-token",
  leaseExpiresAt: "2030-01-01T00:00:00.000Z"
});

function fixture(renew = async () => ({ leaseExpiresAt: "2030-01-01T00:01:00.000Z" })) {
  const calls = [];
  const stageStore = {
    async renewStageAttemptLease(args) {
      calls.push(args);
      return renew(args);
    }
  };
  return { stageStore, calls };
}

test("stage supervisor renews the exact durable attempt lease while handler runs", async () => {
  const { stageStore, calls } = fixture();
  const supervisor = createStageAttemptLeaseSupervisor({
    stageStore, attempt, heartbeatIntervalMs: 10, leaseMs: 1000
  });
  const result = await supervisor.run(async ({ signal }) => {
    await new Promise(resolve => setTimeout(resolve, 35));
    assert.equal(signal.aborted, false);
    return "stage-output";
  });
  assert.equal(result, "stage-output");
  assert.ok(calls.length >= 1);
  assert.equal(calls[0].executionRunId, attempt.executionRunId);
  assert.equal(calls[0].attemptId, attempt.id);
  assert.equal(calls[0].workerId, attempt.workerId);
  assert.equal(calls[0].leaseToken, attempt.leaseToken);
  assert.equal(supervisor.status().stopped, true);
});

test("lost stage lease aborts the handler and rejects the whole stage", async () => {
  const { stageStore } = fixture(async () => null);
  const supervisor = createStageAttemptLeaseSupervisor({
    stageStore, attempt, heartbeatIntervalMs: 10, leaseMs: 1000
  });
  let observedAbort = false;
  await assert.rejects(
    supervisor.run(({ signal }) => new Promise((resolve, reject) => {
      signal.addEventListener("abort", () => {
        observedAbort = true;
        reject(signal.reason);
      }, { once: true });
    })),
    /stage_attempt_heartbeat_failed/
  );
  assert.equal(observedAbort, true);
  assert.equal(supervisor.status().healthy, false);
});

test("heartbeat errors fail closed without leaking provider error text", async () => {
  const { stageStore } = fixture(async () => { throw new Error("private provider response"); });
  const supervisor = createStageAttemptLeaseSupervisor({
    stageStore, attempt, heartbeatIntervalMs: 10, leaseMs: 1000
  });
  await assert.rejects(
    supervisor.run(() => new Promise(() => {})),
    error => {
      assert.equal(error.message, "stage_attempt_heartbeat_failed");
      assert.equal(error.message.includes("private"), false);
      return true;
    }
  );
});

test("parent cancellation stops the stage handler", async () => {
  const { stageStore } = fixture();
  const parent = new AbortController();
  const supervisor = createStageAttemptLeaseSupervisor({
    stageStore, attempt, heartbeatIntervalMs: 1000, leaseMs: 2000
  });
  const pending = supervisor.run(({ signal }) => new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  }), { signal: parent.signal });
  parent.abort(new Error("parent_cancelled"));
  await assert.rejects(pending, /parent_cancelled/);
  assert.equal(supervisor.status().stopped, true);
});

test("supervisor validates lease bounds and attempt fencing fields", () => {
  const { stageStore } = fixture();
  assert.throws(() => createStageAttemptLeaseSupervisor({
    stageStore, attempt: { ...attempt, leaseToken: "" }
  }), /leaseToken/);
  assert.throws(() => createStageAttemptLeaseSupervisor({
    stageStore, attempt, heartbeatIntervalMs: 30000, leaseMs: 30000
  }), /exceed the heartbeat interval/);
});
