import test from "node:test";
import assert from "node:assert/strict";
import {
  createPersonalAITrainingSubmission,
  assertPersonalAITrainingOwner,
  PERSONAL_AI_TRAINING_CHOICES
} from "./personal-ai-training-contract.mjs";

const hash = "b".repeat(64);
const base = {
  category: "design_ux_ui",
  mode: "similar_to_example",
  instructions: "Use this as a reference for layout and spacing.",
  assets: [{ assetId: "reference_1", type: "image", byteLength: 2048, sha256: hash }]
};

test("creates a private user-owned training record from trusted auth context", () => {
  const record = createPersonalAITrainingSubmission({ ...base, ownerUserId: "attacker-choice" }, { actorUserId: "user-1" });
  assert.equal(record.ownerUserId, "user-1");
  assert.equal(record.visibility, "owner_only");
  assert.equal(record.sharing, "disabled");
  assert.equal(record.adminVisibility, "denied");
  assert.equal(record.otherMemberVisibility, "denied");
  assert.equal(record.providerTraining, "not_enabled");
  assert.equal(record.assets[0].processingStatus, "pending_quarantine");
});

test("rejects missing trusted identity and invalid category or mode", () => {
  assert.throws(() => createPersonalAITrainingSubmission(base, {}), /personal_training_auth_required/);
  assert.throws(() => createPersonalAITrainingSubmission({ ...base, category: "shared" }, { actorUserId: "user-1" }), /personal_training_selection_invalid/);
  assert.throws(() => createPersonalAITrainingSubmission({ ...base, mode: "automatic_global" }, { actorUserId: "user-1" }), /personal_training_selection_invalid/);
});

test("rejects malformed, duplicate, and oversized assets", () => {
  assert.throws(() => createPersonalAITrainingSubmission({ ...base, assets: [{ assetId: "../bad", type: "image", byteLength: 1, sha256: hash }] }, { actorUserId: "user-1" }), /personal_training_asset_invalid/);
  assert.throws(() => createPersonalAITrainingSubmission({ ...base, assets: [base.assets[0], base.assets[0]] }, { actorUserId: "user-1" }), /personal_training_asset_duplicate/);
  assert.throws(() => createPersonalAITrainingSubmission({ ...base, assets: [{ assetId: "huge", type: "video", byteLength: 200 * 1024 * 1024, sha256: hash }] }, { actorUserId: "user-1" }), /personal_training_asset_invalid/);
});

test("only the owning user can read a private training record", () => {
  const record = createPersonalAITrainingSubmission(base, { actorUserId: "user-1" });
  assert.equal(assertPersonalAITrainingOwner(record, { actorUserId: "user-1" }), record);
  assert.throws(() => assertPersonalAITrainingOwner(record, { actorUserId: "user-2" }), /personal_training_forbidden/);
  assert.throws(() => assertPersonalAITrainingOwner(record, { actorUserId: "admin-1" }), /personal_training_forbidden/);
  assert.throws(() => assertPersonalAITrainingOwner({ ...record, sharing: "enabled" }, { actorUserId: "user-1" }), /personal_training_forbidden/);
});

test("exposes selectable training categories and learning modes", () => {
  assert.ok(PERSONAL_AI_TRAINING_CHOICES.categories.includes("design_ux_ui"));
  assert.ok(PERSONAL_AI_TRAINING_CHOICES.categories.includes("website_app_bot"));
  assert.ok(PERSONAL_AI_TRAINING_CHOICES.modes.includes("follow_example"));
  assert.ok(PERSONAL_AI_TRAINING_CHOICES.modes.includes("similar_to_example"));
});
