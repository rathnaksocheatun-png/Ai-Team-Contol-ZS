const SOURCE_TYPES = new Set(["pdf", "docx", "pptx", "txt", "md", "csv"]);
const CATEGORIES = new Set(["problem", "root_cause", "resolution", "lesson", "workflow", "preference"]);
const MAX_ITEMS = 20;
const MAX_EVIDENCE_RECORDS = 2000;
const MAX_LESSON_BODY = 3000;
const MAX_TOTAL_LESSON_CHARS = 20000;
const ID = /^[A-Za-z0-9_-]{1,128}$/;
const validId = value => typeof value === "string" && ID.test(value);

export class DocumentLearningError extends Error {
  constructor(code) { super(code); this.name = "DocumentLearningError"; this.code = code; }
}
function fail(code) { throw new DocumentLearningError(code); }
function record(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }

/**
 * Converts output from a separately isolated document extractor and AI analysis
 * into short, evidence-linked proposals. It does not read files, parse formats,
 * execute OCR, call an AI provider, persist data, or approve lessons.
 */
export function createDocumentLearningProposals(input, { actorRole, adminSubject, actorSubject } = {}) {
  if (actorRole !== "admin" || typeof adminSubject !== "string" || !adminSubject || actorSubject !== adminSubject) fail("document_learning_admin_required");
  if (!record(input) || !validId(input.sourceId) || !SOURCE_TYPES.has(input.sourceType) ||
      input.extractionStatus !== "normalized_untrusted" || input.reviewStatus !== "review_complete" ||
      !Array.isArray(input.evidenceRecords) || input.evidenceRecords.length < 1 ||
      input.evidenceRecords.length > MAX_EVIDENCE_RECORDS ||
      !Array.isArray(input.lessons) || input.lessons.length < 1 || input.lessons.length > MAX_ITEMS) {
    fail("document_learning_input_invalid");
  }
  const evidence = new Map();
  for (const item of input.evidenceRecords) {
    if (!record(item) || !validId(item.recordId) ||
        !Number.isSafeInteger(item.pageOrSlide) || item.pageOrSlide < 1 ||
        typeof item.text !== "string" || !item.text.trim() || item.text.length > 20000 ||
        typeof item.confidence !== "number" || !Number.isFinite(item.confidence) ||
        item.confidence < 0 || item.confidence > 1) fail("document_learning_evidence_invalid");
    if (evidence.has(item.recordId)) fail("document_learning_evidence_duplicate");
    evidence.set(item.recordId, Object.freeze({
      pageOrSlide: item.pageOrSlide,
      confidence: item.confidence,
      text: item.text
    }));
  }
  let totalChars = 0;
  const proposals = input.lessons.map(lesson => {
    if (!record(lesson) || !CATEGORIES.has(lesson.category) ||
        typeof lesson.title !== "string" || !lesson.title.trim() || lesson.title.length > 180 ||
        typeof lesson.body !== "string" || !lesson.body.trim() || lesson.body.length > MAX_LESSON_BODY ||
        !Array.isArray(lesson.evidenceRecordIds) || lesson.evidenceRecordIds.length < 1 ||
        lesson.evidenceRecordIds.length > 20 ||
        lesson.evidenceRecordIds.some(id => typeof id !== "string" || !evidence.has(id)) ||
        new Set(lesson.evidenceRecordIds).size !== lesson.evidenceRecordIds.length) {
      fail("document_learning_lesson_invalid");
    }
    if (lesson.containsCredentials === true || lesson.containsPersonalData === true ||
        lesson.containsPrivateChainOfThought === true || lesson.containsUnreviewedExternalContent === true) {
      fail("document_learning_sensitive_content_blocked");
    }
    const cited = lesson.evidenceRecordIds.map(id => evidence.get(id));
    if (cited.some(item => item.confidence < 0.85)) fail("document_learning_low_confidence_evidence");
    totalChars += lesson.title.length + lesson.body.length;
    if (totalChars > MAX_TOTAL_LESSON_CHARS) fail("document_learning_total_limit_exceeded");
    return Object.freeze({
      category: lesson.category,
      title: lesson.title.trim(),
      body: lesson.body.trim(),
      evidence: Object.freeze(lesson.evidenceRecordIds.map(id => Object.freeze({
        recordId: id,
        pageOrSlide: evidence.get(id).pageOrSlide
      }))),
      status: "pending_admin_review",
      visibility: "internal_ai_only",
      providerScope: Object.freeze(["openai", "anthropic", "google", "deepseek", "xai"]),
      sourceReference: input.sourceId
    });
  });
  return Object.freeze({
    schemaVersion: 1,
    sourceType: input.sourceType,
    proposalStatus: "pending_admin_review",
    originalDocumentStoredInProposal: false,
    rawExtractedTextStoredInProposal: false,
    memberVisibility: "none",
    proposals: Object.freeze(proposals)
  });
}
