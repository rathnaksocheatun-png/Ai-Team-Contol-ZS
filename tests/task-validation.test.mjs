import test from "node:test";
import assert from "node:assert/strict";
import { validateTaskRequest } from "../backend/task-validation.mjs";

test("accepts a valid explicitly approved task bound to the selected account", () => {
  const result = validateTaskRequest({
    account: "owner",
    repository: "owner/project",
    task: "Review the README and propose safe improvements.",
    approved: true
  });
  assert.equal(result.ok, true);
  assert.equal(result.value.account, "owner");
  assert.equal(result.value.execution, "not_started");
});

test("rejects missing approval or missing account", () => {
  assert.equal(validateTaskRequest({ account: "owner", repository: "owner/project", task: "Review code" }).ok, false);
  assert.equal(validateTaskRequest({ repository: "owner/project", task: "Review code", approved: true }).ok, false);
});

test("rejects malformed repository names while allowing organization repositories", () => {
  for (const repository of ["owner", "../repo/name", "owner/name/extra", "owner/.."]) {
    assert.equal(validateTaskRequest({ account: "owner", repository, task: "Review", approved: true }).ok, false);
  }
  assert.equal(validateTaskRequest({ account: "another", repository: "owner/project", task: "Review", approved: true }).ok, true);
});

test("rejects empty and oversized task descriptions", () => {
  assert.equal(validateTaskRequest({ account: "owner", repository: "owner/repo", task: " ", approved: true }).ok, false);
  assert.equal(validateTaskRequest({ account: "owner", repository: "owner/repo", task: "x".repeat(8001), approved: true }).ok, false);
});
