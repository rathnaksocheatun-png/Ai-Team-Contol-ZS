import test from "node:test";
import assert from "node:assert/strict";
import { validateTaskRequest } from "../backend/task-validation.mjs";

test("accepts a valid explicitly approved task", () => {
  const result = validateTaskRequest({
    repository: "owner/project",
    task: "Review the README and propose safe improvements.",
    approved: true
  });
  assert.equal(result.ok, true);
  assert.equal(result.value.execution, "not_started");
});

test("rejects missing approval", () => {
  const result = validateTaskRequest({ repository: "owner/project", task: "Review code" });
  assert.equal(result.ok, false);
});

test("rejects malformed repository names", () => {
  for (const repository of ["owner", "../repo/name", "owner/name/extra", "owner/.."]) {
    assert.equal(validateTaskRequest({ repository, task: "Review", approved: true }).ok, false);
  }
});

test("rejects empty and oversized task descriptions", () => {
  assert.equal(validateTaskRequest({ repository: "owner/repo", task: " ", approved: true }).ok, false);
  assert.equal(validateTaskRequest({ repository: "owner/repo", task: "x".repeat(8001), approved: true }).ok, false);
});
