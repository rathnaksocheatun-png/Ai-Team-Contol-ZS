const MAX_ASSETS = 50;
const MAX_ASSET_BYTES = 100 * 1024 * 1024;
const MAX_INSTRUCTIONS = 5000;
const ALLOWED_ASSET_TYPES = new Set(["pdf", "docx", "pptx", "txt", "md", "csv", "image", "video"]);
const TRAINING_CATEGORIES = new Set([
  "design_ux_ui", "website_app_bot", "programming_code", "writing_content",
  "business_workflow", "image_video_reference", "custom"
]);
const TRAINING_MODES = new Set(["follow_example", "similar_to_example", "learn_preferences", "custom_instructions"]);

export class PersonalAITrainingError extends Error {
  constructor(code) { super(code); this.name = "PersonalAITrainingError"; this.code = code; }
}
function fail(code) { throw new PersonalAITrainingError(code); }
function isRecord(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }
function validId(value) { return typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value); }

/**
 * Builds a private per-user training record. actorUserId must come from
 * request.auth after verified server-side authentication, never from the body.
 * This contract validates metadata only; it does not upload, parse, or train a model.
 */
export function createPersonalAITrainingSubmission(input, { actorUserId } = {}) {
  if (!validId(actorUserId)) fail("personal_training_auth_required");
  if (!isRecord(input) || !TRAINING_CATEGORIES.has(input.category) ||
      !TRAINING_MODES.has(input.mode)) fail("personal_training_selection_invalid");
  if (typeof input.instructions !== "string" || input.instructions.length > MAX_INSTRUCTIONS ||
      input.instructions.includes("\u0000")) fail("personal_training_instructions_invalid");
  if (!Array.isArray(input.assets) || input.assets.length > MAX_ASSETS) fail("personal_training_assets_invalid");

  const assets = input.assets.map(asset => {
    if (!isRecord(asset) || !validId(asset.assetId) || !ALLOWED_ASSET_TYPES.has(asset.type) ||
        !Number.isSafeInteger(asset.byteLength) || asset.byteLength < 1 ||
        asset.byteLength > MAX_ASSET_BYTES ||
        typeof asset.sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(asset.sha256)) {
      fail("personal_training_asset_invalid");
    }
    return Object.freeze({
      assetId: asset.assetId, type: asset.type, byteLength: asset.byteLength,
      sha256: asset.sha256.toLowerCase(), processingStatus: "pending_quarantine"
    });
  });
  if (new Set(assets.map(asset => asset.assetId)).size !== assets.length) {
    fail("personal_training_asset_duplicate");
  }
  const totalBytes = assets.reduce((sum, asset) => sum + asset.byteLength, 0);
  if (!Number.isSafeInteger(totalBytes) || totalBytes > MAX_ASSET_BYTES) {
    fail("personal_training_total_size_exceeded");
  }

  return Object.freeze({
    schemaVersion: 1,
    submissionId: validId(input.submissionId) ? input.submissionId : null,
    ownerUserId: actorUserId,
    category: input.category,
    mode: input.mode,
    instructions: input.instructions,
    assets: Object.freeze(assets),
    totalBytes,
    status: "pending_quarantine",
    visibility: "owner_only",
    sharing: "disabled",
    adminVisibility: "denied",
    otherMemberVisibility: "denied",
    providerTraining: "not_enabled"
  });
}

/** Enforces owner-scoped reads before a private record is returned. */
export function assertPersonalAITrainingOwner(record, { actorUserId } = {}) {
  if (!isRecord(record) || !validId(actorUserId) || record.ownerUserId !== actorUserId ||
      record.visibility !== "owner_only" || record.sharing !== "disabled") {
    fail("personal_training_forbidden");
  }
  return record;
}

export const PERSONAL_AI_TRAINING_CHOICES = Object.freeze({
  categories: Object.freeze([...TRAINING_CATEGORIES]),
  modes: Object.freeze([...TRAINING_MODES])
});
