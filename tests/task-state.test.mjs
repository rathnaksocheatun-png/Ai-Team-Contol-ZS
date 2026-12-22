import test from "node:test";
import assert from "node:assert/strict";
import { canTransitionTask, transitionTask } from "../backend/task-state.mjs";

test("requires planning and explicit approval before execution", () => {
  assert.equal(canTransitionTask("queued", "executing"), false);
  assert.equal(canTransitionTask("planning", "awaiting_approval"), true);
  assert.equal(canTransitionTask("awaiting_approval", "approved"), true);
  assert.equal(canTransitionTask("approved", "executing"), true);
});

test("allows cancellation before verification but not after terminal states", () => {
  assert.equal(canTransitionTask("queued", "cancelled"), true);
  assert.equal(canTransitionTask("executing", "cancelled"), true);
  assert.equal(canTransitionTask("completed", "cancelled"), false);
});

test("transition helper returns a new immutable record", () => {
  const original = { id: "task-1", status: "queued" };
  const result = transitionTask(original, "planning");
  assert.equal(result.ok, true);
  assert.equal(result.value.status, "planning");
  assert.equal(original.status, "queued");
  assert.equal(Object.isFrozen(result.value), true);
});

test("rejects invalid transitions", () => {
  assert.equal(transitionTask({ status: "queued" }, "completed").ok, false);
});
