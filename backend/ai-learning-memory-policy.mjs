const PROVIDERS = new Set(["openai", "anthropic", "google", "deepseek", "xai"]);
const MEMORY_CATEGORIES = new Set(["problem", "root_cause", "resolution", "lesson", "preference", "workflow"]);
const MAX_TITLE = 180;
const MAX_BODY = 8000;
const MAX_TAGS = 20;
const MAX_TAG_LENGTH = 40;
const MAX_REVISIONS = 100;
export class AILearningMemoryError extends Error {
  constructor(code) { super(code); this.name = "AILearningMemoryError"; this.code = code; }
}
function fail(code) { throw new AILearningMemoryError(code); }
function isRecord(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }
function safeText(value, max, code) {
  if (typeof value !== "string" || !value.trim() || value.length > max || value.includes("\u0000")) fail(code);
  return value.trim();
}
/** Validates a proposed lesson for an Admin-reviewed shared knowledge base. */
export function createLearningMemoryProposal(input) {
  if (!isRecord(input) || !MEMORY_CATEGORIES.has(input.category)) fail("learning_memory_category_invalid");
  const title = safeText(input.title, MAX_TITLE, "learning_memory_title_invalid");
  const body = safeText(input.body, MAX_BODY, "learning_memory_body_invalid");
  if (!Array.isArray(input.tags) || input.tags.length > MAX_TAGS ||
      input.tags.some(tag => typeof tag !== "string" || !tag.trim() || tag.length > MAX_TAG_LENGTH)) fail("learning_memory_tags_invalid");
  if (typeof input.sourceTaskId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(input.sourceTaskId)) fail("learning_memory_source_invalid");
  if (input.containsCredentials === true || input.containsPersonalData === true ||
      input.containsPrivateChainOfThought === true || input.containsUnreviewedExternalContent === true) {
    fail("learning_memory_sensitive_content_blocked");
  }
  return Object.freeze({
    schemaVersion: 1, category: input.category, title, body,
    tags: Object.freeze([...new Set(input.tags.map(tag => tag.trim().toLowerCase()))]),
    sourceTaskId: input.sourceTaskId, status: "pending_admin_review",
    visibility: "internal_ai_only", providerScope: Object.freeze([...PROVIDERS]),
    approvedBy: null, revision: 1
  });
}
export function approveLearningMemory(proposal, { actorRole, adminSubject, actorSubject } = {}) {
  if (!isRecord(proposal) || proposal.schemaVersion !== 1 || proposal.status !== "pending_admin_review") fail("learning_memory_proposal_invalid");
  if (actorRole !== "admin" || typeof adminSubject !== "string" || !adminSubject || actorSubject !== adminSubject) fail("learning_memory_admin_required");
  if (!Array.isArray(proposal.providerScope) || proposal.providerScope.some(id => !PROVIDERS.has(id))) fail("learning_memory_provider_scope_invalid");
  return Object.freeze({ ...proposal, status: "approved", approvedBy: actorSubject, approvedAt: null, revision: proposal.revision + 1 });
}
export function selectLearningMemoryContext(entries, { providerId, maxEntries = 20, maxChars = 12000 } = {}) {
  if (!PROVIDERS.has(providerId)) fail("learning_memory_provider_invalid");
  if (!Array.isArray(entries) || !Number.isSafeInteger(maxEntries) || maxEntries < 1 || maxEntries > 50 ||
      !Number.isSafeInteger(maxChars) || maxChars < 1 || maxChars > 20000) fail("learning_memory_selection_invalid");
  let usedChars = 0;
  const selected = [];
  for (const entry of entries) {
    if (!isRecord(entry) || entry.status !== "approved" || entry.visibility !== "internal_ai_only" ||
        !Array.isArray(entry.providerScope) || !entry.providerScope.includes(providerId)) continue;
    if (typeof entry.title !== "string" || typeof entry.body !== "string" || entry.title.length > MAX_TITLE || entry.body.length > MAX_BODY) continue;
    const content = entry.title + "\n" + entry.body;
    if (usedChars + content.length > maxChars) continue;
    selected.push(Object.freeze({ category: entry.category, title: entry.title, body: entry.body }));
    usedChars += content.length;
    if (selected.length >= maxEntries) break;
  }
  return Object.freeze({ providerId, memoryStatus: "approved_context_only", entries: Object.freeze(selected), totalChars: usedChars });
}
export function createLearningMemoryRevision(current, proposal, { actorRole, adminSubject, actorSubject } = {}) {
  if (!isRecord(current) || current.status !== "approved" || !Number.isSafeInteger(current.revision) || current.revision < 2 || current.revision > MAX_REVISIONS) fail("learning_memory_current_invalid");
  if (actorRole !== "admin" || !adminSubject || actorSubject !== adminSubject) fail("learning_memory_admin_required");
  if (!isRecord(proposal) || proposal.category !== current.category) fail("learning_memory_revision_invalid");
  const revised = createLearningMemoryProposal({ ...proposal, sourceTaskId: current.sourceTaskId, tags: proposal.tags ?? current.tags });
  return Object.freeze({ previousRevision: current.revision, proposedRevision: current.revision + 1, previousStatus: "approved", nextStatus: "pending_admin_review", proposal: revised });
}
