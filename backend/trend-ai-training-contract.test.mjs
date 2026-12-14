import test from "node:test";
import assert from "node:assert/strict";
import { createTrendAITrainingSubmission, createTrendAIMemberMediaManifest } from "./trend-ai-training-contract.mjs";
const admin = { actorRole: "admin", adminSubject: "admin-sub", actorSubject: "admin-sub" };
const hash = "a".repeat(64);
function submission(overrides = {}) {
  return createTrendAITrainingSubmission({ instructions: "Study the visual style and workflow; do not copy protected content.", assets: [{ assetId: "asset_img_1", type: "image", byteLength: 1024, sha256: hash }], ...overrides }, admin);
}
test("only Admin can submit training material", () => {
  assert.throws(() => createTrendAITrainingSubmission({ instructions: "", assets: [{ assetId: "a1", type: "image", byteLength: 1, sha256: hash }] }, { actorRole: "member", adminSubject: "admin-sub", actorSubject: "member-sub" }), /trend_ai_admin_required/);
});
test("creates private pending submission with separate member visibility policy", () => {
  const item = submission();
  assert.equal(item.status, "pending_security_review");
  assert.equal(item.promptVisibility, "admin_only");
  assert.equal(item.extractedTextVisibility, "admin_only");
  assert.equal(item.memberVisibility, "approved_media_only");
  assert.equal(item.assets[0].processingStatus, "pending_quarantine");
});
test("rejects malformed, duplicate, and oversized assets", () => {
  assert.throws(() => submission({ assets: [{ assetId: "../bad", type: "image", byteLength: 10, sha256: hash }] }), /trend_ai_asset_invalid/);
  assert.throws(() => submission({ assets: [{ assetId: "a1", type: "image", byteLength: 10, sha256: hash }, { assetId: "a1", type: "video", byteLength: 10, sha256: hash }] }), /trend_ai_asset_duplicate/);
  assert.throws(() => submission({ assets: [{ assetId: "a1", type: "video", byteLength: 600 * 1024 * 1024, sha256: hash }] }), /trend_ai_asset_invalid/);
});
test("member manifest exposes only approved image/video references", () => {
  const pending = submission();
  const manifest = createTrendAIMemberMediaManifest({ ...pending, status: "approved" }, [{ assetId: "asset_img_1", type: "image", mediaRef: "media_ref_1", approved: true }]);
  assert.deepEqual(manifest, { visibility: "approved_media_only", media: [{ type: "image", mediaRef: "media_ref_1" }] });
  assert.equal("instructions" in manifest, false);
  assert.equal("assets" in manifest, false);
});
test("rejects unapproved media and attempts to expose documents to members", () => {
  const approved = { ...submission(), status: "approved" };
  assert.throws(() => createTrendAIMemberMediaManifest(approved, [{ assetId: "asset_img_1", type: "image", mediaRef: "media_ref_1", approved: false }]), /trend_ai_member_media_invalid/);
  assert.throws(() => createTrendAIMemberMediaManifest(approved, [{ assetId: "asset_img_1", type: "pdf", mediaRef: "media_ref_1", approved: true }]), /trend_ai_member_media_invalid/);
});
