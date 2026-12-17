const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const MAX_TASK_LENGTH = 8000;

export function validateTaskRequest(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "Request body must be a JSON object." };
  }

  const repository = typeof input.repository === "string" ? input.repository.trim() : "";
  const task = typeof input.task === "string" ? input.task.trim() : "";

  if (!REPO_PATTERN.test(repository) || repository.includes("..")) {
    return { ok: false, error: "Select a valid GitHub repository in owner/name format." };
  }
  if (!task) return { ok: false, error: "Describe the task before continuing." };
  if (task.length > MAX_TASK_LENGTH) {
    return { ok: false, error: `Task description must be at most ${MAX_TASK_LENGTH} characters.` };
  }
  if (input.approved !== true) {
    return { ok: false, error: "Explicit approval of the complete task plan is required." };
  }

  return {
    ok: true,
    value: Object.freeze({
      repository,
      task,
      approved: true,
      execution: "not_started"
    })
  };
}
