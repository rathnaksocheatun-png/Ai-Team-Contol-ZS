import { createHash } from "node:crypto";

const ROLES = Object.freeze(["planner", "developer", "reviewer", "coordinator"]);
const PROVIDERS = new Set(["openai", "anthropic", "google", "deepseek", "xai"]);
const digest = value => createHash("sha256").update(value, "utf8").digest("hex");

function fail(message) { throw new Error("Provider execution plan rejected: " + message); }

export function createAIProviderExecutionPlan({ run, task, profiles }) {
  if (!run || typeof run !== "object") throw new TypeError("An execution run is required.");
  if (!task || typeof task !== "object") throw new TypeError("The approved task is required.");
  if (run.status !== "awaiting_execution_confirmation") fail("run is not awaiting confirmation");
  if (task.status !== "approved" || task.id !== run.taskId || task.userId !== run.userId) fail("approved task ownership or state mismatch");
  if (typeof task.plan !== "string" || digest(task.plan) !== task.planDigest || task.planDigest !== run.planDigest) fail("approved plan digest mismatch");
  if (!Array.isArray(profiles) || !Array.isArray(run.assignments) || run.assignments.length !== ROLES.length) fail("four stored role assignments are required");

  const byId = new Map(profiles.map(profile => [profile.id, profile]));
  const seenRoles = new Set();
  const seenProfiles = new Set();
  const seenProviders = new Set();
  const stages = [];

  for (const role of ROLES) {
    const assignment = run.assignments.find(item => item?.role === role);
    if (!assignment || seenRoles.has(role)) fail("role assignment is missing or duplicated");
    seenRoles.add(role);
    if (typeof assignment.profileId !== "string" || !assignment.profileId.trim()) fail("profile assignment is invalid");
    if (seenProfiles.has(assignment.profileId)) fail("a profile cannot be reused across roles");
    seenProfiles.add(assignment.profileId);

    const profile = byId.get(assignment.profileId);
    if (!profile || profile.status !== "ready" || profile.enabled !== true) fail("an assigned provider profile is unavailable");
    if (!PROVIDERS.has(profile.providerId) || assignment.providerId !== profile.providerId || assignment.model !== profile.model) fail("stored provider assignment no longer matches the selected profile");
    if (seenProviders.has(profile.providerId)) fail("each role must use a different provider");
    seenProviders.add(profile.providerId);

    stages.push(Object.freeze({
      order: stages.length + 1,
      role,
      profileId: profile.id,
      providerId: profile.providerId,
      model: profile.model
    }));
  }

  return Object.freeze({
    runId: run.id,
    taskId: task.id,
    userId: run.userId,
    planDigest: run.planDigest,
    stages: Object.freeze(stages),
    mode: "plan_only",
    providerCallsEnabled: false,
    githubWritesEnabled: false,
    credentialsResolved: false,
    notice: "Provider assignments validated. No credentials were read and no AI provider or GitHub operation was started."
  });
}
