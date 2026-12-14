import { validateTeamAssignments, createAITeamOrchestrator } from "./ai-team-orchestrator.mjs";
import { createHash } from "node:crypto";

const digest = value => createHash("sha256").update(value, "utf8").digest("hex");
const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const MAX_RESULT_CHARS = 64000;

function safeResult(result, runId) {
  if (!result || result.status !== "review_ready" || result.executionSideEffects !== false ||
      !Array.isArray(result.reports) || result.reports.length !== 3 ||
      !result.final || typeof result.final.content !== "string") {
    throw new Error("provider_result_invalid");
  }
  const reports = result.reports.map(report => {
    if (!report || typeof report.role !== "string" || typeof report.content !== "string" ||
        report.content.length < 1 || report.content.length > 16000) throw new Error("provider_result_invalid");
    return Object.freeze({ role: report.role, providerId: report.providerId, model: report.model, content: report.content });
  });
  if (result.final.content.length < 1 || result.final.content.length > 16000) throw new Error("provider_result_invalid");
  const total = reports.reduce((n, item) => n + item.content.length, result.final.content.length);
  if (total > MAX_RESULT_CHARS) throw new Error("provider_result_too_large");
  return Object.freeze({
    status: "review_ready",
    runId,
    reports: Object.freeze(reports),
    final: Object.freeze({ role: "coordinator", providerId: result.final.providerId, model: result.final.model, content: result.final.content }),
    completedAt: typeof result.completedAt === "string" ? result.completedAt : new Date().toISOString(),
    executionSideEffects: false,
    githubWritesEnabled: false
  });
}

/**
 * Builds a bounded handler for a queue claim. Disabled by default.
 * The caller must provide owner-scoped context loading; never accept task,
 * profiles, credentials, or assignments from a queue payload/client body.
 */
export function createApprovedProviderExecutionHandler({
  loadContext,
  gateway,
  enabled = false,
  maxPlanChars = 6000
} = {}) {
  if (typeof loadContext !== "function") throw new TypeError("An owner-scoped context loader is required.");
  if (!gateway || typeof gateway.generate !== "function") throw new TypeError("A trusted provider gateway is required.");
  if (typeof enabled !== "boolean") throw new TypeError("enabled must be boolean.");
  if (!Number.isInteger(maxPlanChars) || maxPlanChars < 1 || maxPlanChars > 6000) throw new RangeError("Invalid approved plan limit.");
  const orchestrator = createAITeamOrchestrator({ gateway });

  return async function executeApprovedRun({ run, signal }) {
    if (!enabled) throw new Error("provider_execution_disabled");
    if (!run || typeof run.id !== "string" || typeof run.user_id !== "string" ||
        typeof run.task_id !== "string" || typeof run.plan_sha256 !== "string" ||
        !Array.isArray(run.assignments) || run.status !== "running") {
      throw new Error("execution_claim_invalid");
    }
    if (!signal || typeof signal.addEventListener !== "function") throw new Error("execution_signal_required");
    if (signal.aborted) throw new Error("execution_cancelled");

    const context = await loadContext(Object.freeze({ userId: run.user_id, taskId: run.task_id }));
    if (!context || !context.task || !Array.isArray(context.profiles)) throw new Error("execution_context_unavailable");
    const { task, profiles } = context;

    if (task.id !== run.task_id || task.userId !== run.user_id || task.status !== "approved" ||
        task.planDigest !== run.plan_sha256 || digest(task.plan) !== run.plan_sha256 ||
        task.githubAccountId !== run.github_account_id || task.repositoryId !== run.repository_id ||
        task.repositoryFullName !== run.repository_full_name) {
      throw new Error("approved_execution_binding_mismatch");
    }
    if (typeof task.plan !== "string" || task.plan.length > maxPlanChars) throw new Error("approved_plan_too_large");

    const validated = validateTeamAssignments({ task, profiles, assignments: run.assignments });
    if (!sameJson(validated, run.assignments)) throw new Error("provider_assignment_binding_mismatch");
    if (signal.aborted) throw new Error("execution_cancelled");

    const result = await orchestrator.execute({
      userId: run.user_id,
      task,
      taskDescription: task.plan,
      profiles,
      assignments: validated,
      signal
    });
    if (signal.aborted) throw new Error("execution_cancelled");
    return safeResult(result, run.id);
  };
}
