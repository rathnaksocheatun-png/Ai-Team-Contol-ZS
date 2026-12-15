import test from "node:test";
import assert from "node:assert/strict";
import { createTask, approveTask, transitionTask } from "./task-domain.mjs";

const input = {
  userId: "app-user-1",
  githubAccountId: "github-account-7",
  repositoryId: "repo-42",
  repositoryFullName: "owner/project",
  projectType: "website",
  taskDescription: "Add a secure feature to the existing website.",
  plan: "Implement a small, reviewed feature.",
};

function approvalFor(task, overrides = {}) {
  return {
    userId: task.userId,
    githubAccountId: task.githubAccountId,
    repositoryId: task.repositoryId,
    repositoryFullName: task.repositoryFullName,
    planDigest: task.planDigest,
    ...overrides,
  };
}

test("creates a draft task bound to one account, repository, Build project type, and plan digest", () => {
  const task = createTask(input);
  assert.equal(task.status, "draft");
  assert.equal(task.repositoryFullName, input.repositoryFullName);
  assert.equal(task.projectType, "website");
  assert.equal(task.taskDescription,input.taskDescription);
  assert.match(task.planDigest, /^[a-f0-9]{64}$/);
  assert.equal(task.approvedAt, null);
});

test("approval succeeds only when user, account, repository, and plan match", () => {
  const task = createTask(input);
  const approved = approveTask(task, approvalFor(task));
  assert.equal(approved.status, "approved");
  assert.ok(approved.approvedAt);
});

test("approval is rejected if GitHub account or repository changed", () => {
  const task = createTask(input);
  assert.throws(() => approveTask(task, approvalFor(task, { githubAccountId: "other" })), /account changed/);
  assert.throws(() => approveTask(task, approvalFor(task, { repositoryId: "other" })), /repository changed/);
});

test("approval is rejected for another user or altered plan", () => {
  const task = createTask(input);
  assert.throws(() => approveTask(task, approvalFor(task, { userId: "other" })), /does not own/);
  assert.throws(() => approveTask({ ...task, plan: "tampered" }, approvalFor(task)), /plan changed/);
});

test("task transitions enforce approval before queue and terminal states", () => {
  const task = createTask(input);
  assert.throws(() => transitionTask(task, "queued"), /Invalid task status transition/);
  const approved = approveTask(task, approvalFor(task));
  const queued = transitionTask(approved, "queued");
  const running = transitionTask(queued, "running");
  const completed = transitionTask(running, "completed");
  assert.equal(completed.status, "completed");
  assert.throws(() => transitionTask(completed, "running"), /Invalid task status transition/);
});

test("cancellation is represented as a request before terminal cancellation", () => {
  const task = createTask(input);
  const approved = approveTask(task, approvalFor(task));
  const queued = transitionTask(approved, "queued");
  const running = transitionTask(queued, "running");
  const requested = transitionTask(running, "cancel_requested");
  const cancelled = transitionTask(requested, "cancelled");
  assert.equal(cancelled.status, "cancelled");
});

test("rejects project types outside Website, App, Mini App, and Bot", () => {
  for (const projectType of ["game_account_store", "design_slide", "unknown"]) assert.throws(() => createTask({ ...input, projectType }), /projectType/);
});


test("task description is required to be non-empty and bounded",()=>{
 assert.throws(()=>createTask({...input,taskDescription:""}),/taskDescription/);
 assert.throws(()=>createTask({...input,taskDescription:"x".repeat(6001)}),/taskDescription/);
});

test("source context digest is bound to the approved plan and cannot be omitted or changed",()=>{
 const digest="a".repeat(64);
 const task=createTask({...input,plan:input.plan+"\\n\\n<!-- SOURCE_CONTEXT_SHA256:"+digest+" -->"});
 assert.throws(()=>approveTask(task,approvalFor(task)),/Source context digest changed/);
 assert.throws(()=>approveTask(task,approvalFor(task,{sourceContextDigest:"b".repeat(64)})),/Source context digest changed/);
 const approved=approveTask(task,approvalFor(task,{sourceContextDigest:digest}));
 assert.equal(approved.status,"approved");
});
