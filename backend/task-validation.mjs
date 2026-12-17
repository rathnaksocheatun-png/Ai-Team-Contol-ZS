const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const ACCOUNT_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const MAX_TASK_LENGTH = 8000;

export function validateTaskRequest(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "Request body must be a JSON object." };
  }

  const account = typeof input.account === "string" ? input.account.trim() : "";
  const repository = typeof input.repository === "string" ? input.repository.trim() : "";
  const task = typeof input.task === "string" ? input.task.trim() : "";

  if (!ACCOUNT_PATTERN.test(account)) {
    return { ok: false, error: "Select a valid GitHub account explicitly." };
  }
  if (!REPO_PATTERN.test(repository) || repository.includes("..")) {
    return { ok: false, error: "Select a valid GitHub repository in owner/name format." };
  }
  if (repository.split("/")[0].toLowerCase() !== account.toLowerCase()) {
    return { ok: false, error: "The repository owner must match the selected GitHub account." };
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
      account,
      repository,
      task,
      approved: true,
      execution: "not_started"
    })
  };
}
