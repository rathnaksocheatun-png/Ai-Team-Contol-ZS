import { createHash, randomUUID } from "node:crypto";

const BUILD_PROJECT_TYPES = new Set(["website","app","mini_app","bot"]);
const allowedStates = new Set(["draft", "approved", "queued", "running", "completed", "failed", "cancel_requested", "cancelled"]);
const transitions = {
  draft: new Set(["approved", "cancelled"]),
  approved: new Set(["queued", "cancelled"]),
  queued: new Set(["running", "cancelled"]),
  running: new Set(["completed", "failed", "cancel_requested"]),
  cancel_requested: new Set(["cancelled", "completed", "failed"]),
  completed: new Set(),
  failed: new Set(),
  cancelled: new Set(),
};

function sourceContextDigestFromPlan(plan) {
  const match = typeof plan === "string" ? plan.match(/\n<!-- SOURCE_CONTEXT_SHA256:([a-f0-9]{64}) -->$/) : null;
  return match?.[1] ?? null;
}

function requiredString(value, label, max = 2000) {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new TypeError(label + " must be a non-empty string of at most " + max + " characters.");
  }
  return value.trim();
}

export function createTask(input) {
  const userId = requiredString(input.userId, "userId", 128);
  const githubAccountId = requiredString(input.githubAccountId, "githubAccountId", 128);
  const repositoryId = requiredString(input.repositoryId, "repositoryId", 128);
  const repositoryFullName = requiredString(input.repositoryFullName, "repositoryFullName", 255);
  const taskDescription = requiredString(input.taskDescription ?? input.plan, "taskDescription", 6000);
  const plan = requiredString(input.plan, "plan", 20000);
  const projectType = requiredString(input.projectType, "projectType", 32);
  if (!BUILD_PROJECT_TYPES.has(projectType)) throw new TypeError("projectType must be Website, App, Mini App, or Bot.");
  const planDigest = createHash("sha256").update(plan, "utf8").digest("hex");

  return Object.freeze({
    id: randomUUID(),
    userId,
    githubAccountId,
    repositoryId,
    repositoryFullName,
    projectType,
    taskDescription,
    plan,
    planDigest,
    status: "draft",
    createdAt: new Date().toISOString(),
    approvedAt: null,
  });
}

export function approveTask(task, approval) {
  if (task.status !== "draft") throw new Error("Only draft tasks can be approved.");
  if (approval.userId !== task.userId) throw new Error("Approval user does not own this task.");
  if (approval.githubAccountId !== task.githubAccountId) throw new Error("Selected GitHub account changed; create a new approval.");
  if (approval.repositoryId !== task.repositoryId || approval.repositoryFullName !== task.repositoryFullName) {
    throw new Error("Selected repository changed; create a new approval.");
  }
  const currentDigest = createHash("sha256").update(task.plan, "utf8").digest("hex");
  if (approval.planDigest !== task.planDigest || currentDigest !== task.planDigest) {
    throw new Error("Task plan changed; approval is invalid.");
  }
  const expectedSourceDigest = sourceContextDigestFromPlan(task.plan);
  if ((approval.sourceContextDigest ?? null) !== expectedSourceDigest) {
    throw new Error("Source context digest changed; approval must be renewed.");
  }
  return Object.freeze({ ...task, status: "approved", approvedAt: new Date().toISOString() });
}

export function transitionTask(task, nextStatus) {
  if (!allowedStates.has(nextStatus)) throw new TypeError("Unknown task status.");
  if (!transitions[task.status]?.has(nextStatus)) {
    throw new Error("Invalid task status transition: " + task.status + " -> " + nextStatus);
  }
  return Object.freeze({ ...task, status: nextStatus });
}
