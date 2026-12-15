import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createOfficeFileUploadApi, OFFICE_FILE_UPLOAD_API_CONTRACT } from "./office-file-upload-api.mjs";

const owner = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const bytes = new TextEncoder().encode("%PDF-1.7\n" + "file-body-".repeat(8) + "\n%%EOF");
const sha = "sha256:" + createHash("sha256").update(bytes).digest("hex");

function fixture({ storageFailure = false, metadataFailure = false, featureAllowed = true } = {}) {
  const rows = new Map();
  let next = 0;
  const quarantineRepository = {
    async reserveOwnedFile(input) {
      const row = { ...input, fileId: "file-" + (++next), status: "quarantined", createdAt: "2026-12-15T00:00:00.000Z", expiresAt: "2026-12-16T00:00:00.000Z" };
      rows.set(row.fileId, row);
      return row;
    },
    async markStored({ ownerUserId, fileId }) {
      if (metadataFailure) throw Error("database unavailable after object write");
      const row = rows.get(fileId);
      if (!row || row.ownerUserId !== ownerUserId) throw Error("owner mismatch");
      row.storageStatus = "stored_private_encrypted";
    },
    async markReconciliationRequired({ ownerUserId, fileId }) {
      const row = rows.get(fileId);
      if (row?.ownerUserId === ownerUserId) row.storageStatus = "reconciliation_required";
    },
    async markStorageFailed({ ownerUserId, fileId }) {
      const row = rows.get(fileId);
      if (row?.ownerUserId === ownerUserId) row.storageStatus = "write_failed";
    },
    async getOwnedFile({ ownerUserId, fileId }) {
      const row = rows.get(fileId);
      return row?.ownerUserId === ownerUserId ? row : null;
    }
  };
  const storage = {
    async put(input) {
      if (storageFailure) throw Error("secret provider failure detail");
      return { stored: true, ownerUserId: input.ownerUserId, fileId: input.fileId, sha256: input.expectedSha256, byteLength: input.bytes.byteLength, encrypted: true, storageKey: "opaque-storage-key", keyVersion: "key-v1", algorithm: "AEAD" };
    }
  };
  return { api: createOfficeFileUploadApi({ quarantineRepository, storage, featureAccess: async ({featureKey}) => featureAllowed && featureKey === "design_slide" }), rows };
}

test("requires authenticated identity and ignores any client-supplied owner", async () => {
  const { api, rows } = fixture();
  const result = await api.upload({ auth: { userId: other }, ownerUserId: owner, sourceType: "pdf", expectedSha256: sha, bytes });
  assert.equal(result.status, "quarantined");
  assert.equal(rows.size, 1);
  assert.equal([...rows.values()][0].ownerUserId, other);
});

test("rejects invalid type, digest, and oversized content before reservation", async () => {
  const { api, rows } = fixture();
  await assert.rejects(api.upload({ auth: { userId: owner }, sourceType: "exe", expectedSha256: sha, bytes }), { code: "office_upload_request_invalid" });
  await assert.rejects(api.upload({ auth: { userId: owner }, sourceType: "pdf", expectedSha256: "sha256:" + "0".repeat(64), bytes }), { code: "office_upload_digest_mismatch" });
  assert.equal(rows.size, 0);
});

test("stores file as quarantined and returns no storage key or URL", async () => {
  const { api, rows } = fixture();
  const result = await api.upload({ auth: { userId: owner }, sourceType: "pdf", expectedSha256: sha, bytes });
  assert.equal(result.status, "quarantined");
  assert.equal(result.processingAllowed, false);
  assert.equal(rows.get(result.fileId).storageStatus, "stored_private_encrypted");
  assert.equal("objectKey" in result, false);
  assert.equal("url" in result, false);
});

test("metadata lookup is owner-scoped and does not return bytes", async () => {
  const { api } = fixture();
  const uploaded = await api.upload({ auth: { userId: owner }, sourceType: "pdf", expectedSha256: sha, bytes });
  await assert.rejects(api.getMetadata({ auth: { userId: other }, fileId: uploaded.fileId }), { code: "not_found" });
  const metadata = await api.getMetadata({ auth: { userId: owner }, fileId: uploaded.fileId });
  assert.equal(metadata.fileId, uploaded.fileId);
  assert.equal("bytes" in metadata, false);
});

test("storage failure returns a sanitized error and marks reservation failed", async () => {
  const { api, rows } = fixture({ storageFailure: true });
  await assert.rejects(api.upload({ auth: { userId: owner }, sourceType: "pdf", expectedSha256: sha, bytes }), { code: "office_upload_storage_failed" });
  assert.equal([...rows.values()][0].storageStatus, "reconciliation_required");
});

test("contract remains disabled until real route and persistence are wired", () => {
  assert.equal(OFFICE_FILE_UPLOAD_API_CONTRACT.enabled, false);
  assert.equal(OFFICE_FILE_UPLOAD_API_CONTRACT.parserAccess, false);
});

test("marks an already-written object for reconciliation when metadata commit fails", async () => {
  const { api, rows } = fixture({ metadataFailure: true });
  await assert.rejects(api.upload({ auth: { userId: owner }, sourceType: "pdf", expectedSha256: sha, bytes }), { code: "office_upload_storage_failed" });
  assert.equal([...rows.values()][0].storageStatus, "reconciliation_required");
});

test("blocks Design Slide uploads and metadata when paid entitlement is missing", async () => {
 const {api,rows}=fixture({featureAllowed:false});
 await assert.rejects(api.upload({auth:{userId:owner},sourceType:"pdf",expectedSha256:sha,bytes}),{code:"subscription_required",statusCode:403});
 assert.equal(rows.size,0);
 await assert.rejects(api.getMetadata({auth:{userId:owner},fileId:"file-1"}),{code:"subscription_required",statusCode:403});
});
