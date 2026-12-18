import test from "node:test";
import assert from "node:assert/strict";
import { createTaskApprovalDigest, matchesTaskApprovalDigest } from "../backend/security/task-approval-digest.mjs";

const base = {
  ownerId: "user-1",
  githubAccountId: "github-installation-7",
  repository: "owner/project",
  taskId: "task-9",
  taskVersion: 1,
  plan: { steps: ["inspect", "test"], permissions: { contents: "read" } }
};

test("creates a deterministic digest independent of object key order", () => {
  const first = createTaskApprovalDigest(base);
  const second = createTaskApprovalDigest({ ...base, plan: { permissions: { contents: "read" }, steps: ["inspect", "test"] } });
  assert.equal(first, second);
  assert.equal(matchesTaskApprovalDigest(first, second), true);
});

test("binds approval digest to owner, account, repository, task version, and plan", () => {
  const original = createTaskApprovalDigest(base);
  for (const change of [
    { ownerId: "another-user" },
    { githubAccountId: "another-account" },
    { repository: "owner/other-repo" },
    { taskId: "another-task" },
    { taskVersion: 2 },
    { plan: { steps: ["inspect", "deploy"], permissions: { contents: "read" } } }
  ]) {
    assert.notEqual(createTaskApprovalDigest({ ...base, ...change }), original);
  }
});

test("rejects unsafe or malformed plan input", () => {
  assert.throws(() => createTaskApprovalDigest({ ...base, repository: "../project" }), /repository/);
  assert.throws(() => createTaskApprovalDigest({ ...base, taskVersion: 0 }), /taskVersion/);
  assert.throws(() => createTaskApprovalDigest({ ...base, plan: { value: Number.NaN } }), /finite/);
  assert.throws(() => createTaskApprovalDigest({ ...base, plan: { nested: { fn() {} } } }), /plain JSON/);
  const cyclic = {}; cyclic.self = cyclic;
  assert.throws(() => createTaskApprovalDigest({ ...base, plan: cyclic }), /nesting depth/);
  const accessor = {};
  Object.defineProperty(accessor, "secret", { enumerable: true, get() { return "unsafe"; } });
  assert.throws(() => createTaskApprovalDigest({ ...base, plan: accessor }), /accessors/);
});

test("compares only valid SHA-256 hex digests", () => {
  const digest = createTaskApprovalDigest(base);
  assert.equal(matchesTaskApprovalDigest(digest, digest), true);
  assert.equal(matchesTaskApprovalDigest(digest, "not-a-digest"), false);
  assert.equal(matchesTaskApprovalDigest(digest, "0".repeat(64)), false);
});
