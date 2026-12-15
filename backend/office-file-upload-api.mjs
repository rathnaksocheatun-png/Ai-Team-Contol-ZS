import { createHash } from "node:crypto";

const MAX_BYTES = 50 * 1024 * 1024;
const TYPES = new Set(["pdf", "docx", "pptx"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256 = /^sha256:[a-f0-9]{64}$/;
const OPAQUE_ID = /^[A-Za-z0-9_-]{1,128}$/;

export class OfficeFileUploadApiError extends Error {
  constructor(code, status = 400) {
    super(code);
    this.name = "OfficeFileUploadApiError";
    this.code = code;
    this.statusCode = status;
  }
}
function fail(code, status) { throw new OfficeFileUploadApiError(code, status); }
function hash(bytes) { return "sha256:" + createHash("sha256").update(bytes).digest("hex"); }

/**
 * Upload orchestration contract. Authenticated identity is supplied only by
 * the server. The repository must atomically reserve owner-scoped metadata;
 * storage is the Phase 97 private encrypted adapter. No browser-supplied owner,
 * file ID, object key, URL, or storage credential is accepted.
 */
export function createOfficeFileUploadApi({ quarantineRepository, storage, featureAccess, maxBytes = MAX_BYTES } = {}) {
  if (!quarantineRepository ||
      typeof quarantineRepository.reserveOwnedFile !== "function" ||
      typeof quarantineRepository.markStored !== "function" ||
      typeof quarantineRepository.markStorageFailed !== "function" ||
      typeof quarantineRepository.markReconciliationRequired !== "function" ||
      !storage || typeof storage.put !== "function" || typeof featureAccess !== "function") {
    fail("office_upload_dependencies_unavailable", 503);
  }
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1024 || maxBytes > MAX_BYTES) {
    fail("office_upload_limit_invalid", 500);
  }

  async function requireDesignSlide(userId) {
    let allowed = false;
    try { allowed = await featureAccess({ userId, featureKey: "design_slide" }) === true; } catch {}
    if (!allowed) fail("subscription_required", 403);
  }

  async function upload({ auth, sourceType, expectedSha256, bytes }) {
    const ownerUserId = auth?.userId;
    if (!UUID.test(ownerUserId || "")) fail("unauthorized", 401);
    await requireDesignSlide(ownerUserId);
    if (!TYPES.has(sourceType) || !SHA256.test(expectedSha256 || "") ||
        !(bytes instanceof Uint8Array) || bytes.byteLength < 16 ||
        bytes.byteLength > maxBytes) {
      fail("office_upload_request_invalid", 400);
    }
    const actualSha256 = hash(bytes);
    if (actualSha256 !== expectedSha256) fail("office_upload_digest_mismatch", 400);

    const reservation = await quarantineRepository.reserveOwnedFile({
      ownerUserId, sourceType, byteLength: bytes.byteLength, sha256: actualSha256
    });
    if (!reservation || reservation.ownerUserId !== ownerUserId ||
        !OPAQUE_ID.test(reservation.fileId || "") ||
        reservation.status !== "quarantined") {
      fail("office_upload_reservation_invalid", 503);
    }

    let storageWriteAttempted = false;
    try {
      storageWriteAttempted = true;
      const stored = await storage.put({
        ownerUserId,
        fileId: reservation.fileId,
        sourceType,
        bytes,
        expectedSha256: actualSha256
      });
      if (!stored || stored.stored !== true || stored.ownerUserId !== ownerUserId ||
          stored.fileId !== reservation.fileId || stored.sha256 !== actualSha256 ||
          stored.byteLength !== bytes.byteLength || stored.encrypted !== true || !OPAQUE_ID.test(stored.storageKey || "")) {
        fail("office_upload_storage_receipt_invalid", 503);
      }
      await quarantineRepository.markStored({
        ownerUserId, fileId: reservation.fileId,
        storageReceipt: {
          byteLength: stored.byteLength, sha256: stored.sha256, storageKey: stored.storageKey,
          encrypted: true, keyVersion: stored.keyVersion, algorithm: stored.algorithm
        }
      });
      return Object.freeze({
        status: "quarantined",
        fileId: reservation.fileId,
        sourceType,
        byteLength: bytes.byteLength,
        sha256: actualSha256,
        processingAllowed: false
      });
    } catch {
      try {
        if (storageWriteAttempted) {
          await quarantineRepository.markReconciliationRequired({
            ownerUserId, fileId: reservation.fileId, safeErrorCode: "storage_metadata_commit_failed"
          });
        } else {
          await quarantineRepository.markStorageFailed({
            ownerUserId, fileId: reservation.fileId, safeErrorCode: "private_storage_write_failed"
          });
        }
      } catch { /* fail closed; reconciliation must inspect pending reservation */ }
      fail("office_upload_storage_failed", 503);
    }
  }

  async function getMetadata({ auth, fileId }) {
    const ownerUserId = auth?.userId;
    if (!UUID.test(ownerUserId || "") || !OPAQUE_ID.test(fileId || "")) fail("invalid_request", 400);
    await requireDesignSlide(ownerUserId);
    const file = await quarantineRepository.getOwnedFile({ ownerUserId, fileId });
    if (!file) fail("not_found", 404);
    return Object.freeze({
      fileId: file.fileId, sourceType: file.sourceType,
      byteLength: file.byteLength, sha256: file.sha256,
      status: file.status, processingAllowed: false,
      createdAt: file.createdAt, expiresAt: file.expiresAt
    });
  }

  return Object.freeze({ upload, getMetadata, maxBytes });
}

export const OFFICE_FILE_UPLOAD_API_CONTRACT = Object.freeze({
  enabled: false,
  paidFeatureKey: "design_slide",
  entitlementRequiredForUploadAndRead: true,
  authenticationRequired: true,
  csrfRequired: true,
  ownerFromVerifiedSessionOnly: true,
  maxBytes: MAX_BYTES,
  allowedTypes: Object.freeze(["pdf", "docx", "pptx"]),
  quarantineOnly: true,
  parserAccess: false,
  memberGalleryPublication: false
});
