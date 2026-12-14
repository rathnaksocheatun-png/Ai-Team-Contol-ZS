import test from "node:test";
import assert from "node:assert/strict";
import { createLearningMemoryProposal, approveLearningMemory, selectLearningMemoryContext, createLearningMemoryRevision } from "./ai-learning-memory-policy.mjs";
function proposal(overrides = {}) {
  return createLearningMemoryProposal({ category: "resolution", title: "Fix CI test setup", body: "Use the correct fixture and verify the workflow result.", tags: ["ci", "testing"], sourceTaskId: "task_123", ...overrides });
}
const admin = { actorRole: "admin", adminSubject: "admin-sub", actorSubject: "admin-sub" };
test("creates pending shared-memory proposal without exposing it to users", () => {
  const item = proposal();
  assert.equal(item.status, "pending_admin_review");
  assert.equal(item.visibility, "internal_ai_only");
  assert.deepEqual(item.providerScope, ["openai", "anthropic", "google", "deepseek", "xai"]);
});
test("rejects secrets, personal data, private reasoning, and unreviewed source material", () => {
  assert.throws(() => proposal({ containsCredentials: true }), /learning_memory_sensitive_content_blocked/);
  assert.throws(() => proposal({ containsPersonalData: true }), /learning_memory_sensitive_content_blocked/);
  assert.throws(() => proposal({ containsPrivateChainOfThought: true }), /learning_memory_sensitive_content_blocked/);
  assert.throws(() => proposal({ containsUnreviewedExternalContent: true }), /learning_memory_sensitive_content_blocked/);
});
test("only exact configured Admin can approve", () => {
  assert.throws(() => approveLearningMemory(proposal(), { ...admin, actorSubject: "member-sub" }), /learning_memory_admin_required/);
  const approved = approveLearningMemory(proposal(), admin);
  assert.equal(approved.status, "approved");
  assert.equal(approved.approvedBy, "admin-sub");
});
test("only approved internal lessons are shared with a provider within context limits", () => {
  const approved = approveLearningMemory(proposal(), admin);
  const pending = proposal({ sourceTaskId: "task_456", title: "Pending lesson" });
  const result = selectLearningMemoryContext([pending, approved], { providerId: "openai" });
  assert.equal(result.entries.length, 1);
  assert.equal(result.entries[0].title, "Fix CI test setup");
  assert.equal(result.memoryStatus, "approved_context_only");
  assert.throws(() => selectLearningMemoryContext([approved], { providerId: "unknown" }), /learning_memory_provider_invalid/);
});
test("creates a new pending revision without mutating the approved version", () => {
  const approved = approveLearningMemory(proposal(), admin);
  const revision = createLearningMemoryRevision(approved, { category: "resolution", title: "Updated CI fix", body: "Updated verified steps.", tags: ["ci"] }, admin);
  assert.equal(revision.previousRevision, 2);
  assert.equal(revision.nextStatus, "pending_admin_review");
  assert.equal(approved.title, "Fix CI test setup");
});
