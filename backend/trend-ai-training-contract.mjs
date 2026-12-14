const MAX_ASSETS = 100;
const MAX_ASSET_BYTES = 500 * 1024 * 1024;
const MAX_INSTRUCTIONS = 5000;
const ALLOWED_TYPES = new Set(["pdf", "docx", "pptx", "txt", "md", "csv", "image", "video"]);
const MEDIA_TYPES = new Set(["image", "video"]);
export class TrendAITrainingError extends Error {
  constructor(code) { super(code); this.name = "TrendAITrainingError"; this.code = code; }
}
function fail(code) { throw new TrendAITrainingError(code); }
function isRecord(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }
function validId(value) { return typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value); }
/** Validates Admin-submitted training metadata; does not parse or upload file bytes. */
export function createTrendAITrainingSubmission(input, { actorRole, adminSubject, actorSubject } = {}) {
  if (actorRole !== "admin" || !adminSubject || actorSubject !== adminSubject) fail("trend_ai_admin_required");
  if (!isRecord(input) || !Array.isArray(input.assets) || input.assets.length < 1 || input.assets.length > MAX_ASSETS) fail("trend_ai_assets_invalid");
  if (typeof input.instructions !== "string" || input.instructions.length > MAX_INSTRUCTIONS || input.instructions.includes("\u0000")) fail("trend_ai_instructions_invalid");
  const assets = input.assets.map(asset => {
    if (!isRecord(asset) || !validId(asset.assetId) || !ALLOWED_TYPES.has(asset.type) ||
        !Number.isSafeInteger(asset.byteLength) || asset.byteLength < 1 || asset.byteLength > MAX_ASSET_BYTES ||
        typeof asset.sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(asset.sha256)) fail("trend_ai_asset_invalid");
    return Object.freeze({ assetId: asset.assetId, type: asset.type, byteLength: asset.byteLength, sha256: asset.sha256.toLowerCase(), processingStatus: "pending_quarantine" });
  });
  if (new Set(assets.map(asset => asset.assetId)).size !== assets.length) fail("trend_ai_asset_duplicate");
  const totalBytes = assets.reduce((sum, asset) => sum + asset.byteLength, 0);
  if (!Number.isSafeInteger(totalBytes) || totalBytes > MAX_ASSET_BYTES) fail("trend_ai_total_size_exceeded");
  return Object.freeze({
    schemaVersion: 1, submissionId: input.submissionId && validId(input.submissionId) ? input.submissionId : null,
    submittedBy: actorSubject, instructions: input.instructions, assets: Object.freeze(assets), totalBytes,
    status: "pending_security_review", memberVisibility: "approved_media_only",
    promptVisibility: "admin_only", extractedTextVisibility: "admin_only", originalFilesVisibility: "admin_only"
  });
}
/** Creates a sanitized member-facing media manifest with no prompt, text, filename, or document metadata. */
export function createTrendAIMemberMediaManifest(submission, approvedMedia) {
  if (!isRecord(submission) || submission.status !== "approved" || !Array.isArray(approvedMedia) || approvedMedia.length > MAX_ASSETS) fail("trend_ai_media_not_approved");
  const sourceIds = new Set(submission.assets.map(asset => asset.assetId));
  const media = approvedMedia.map(item => {
    if (!isRecord(item) || !sourceIds.has(item.assetId) || !MEDIA_TYPES.has(item.type) ||
        typeof item.mediaRef !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(item.mediaRef) || item.approved !== true) fail("trend_ai_member_media_invalid");
    return Object.freeze({ type: item.type, mediaRef: item.mediaRef });
  });
  return Object.freeze({ visibility: "approved_media_only", media: Object.freeze(media) });
}
