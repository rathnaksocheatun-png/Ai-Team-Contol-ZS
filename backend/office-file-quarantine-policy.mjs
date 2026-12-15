const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ID = /^[A-Za-z0-9_-]{1,128}$/;
const SHA256 = /^sha256:[a-f0-9]{64}$/;
const TYPES = new Set(["pdf", "docx", "pptx"]);
const STATUSES = new Set(["quarantined", "preflight_passed_quarantined", "rejected", "expired", "deleted"]);
const TERMINAL = new Set(["rejected", "expired", "deleted"]);
const MAX_BYTES = 50 * 1024 * 1024;
const DEFAULT_RETENTION_MS = 24 * 60 * 60 * 1000;
const MAX_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

export class OfficeFileQuarantinePolicyError extends Error {
  constructor(code) {
    super(code);
    this.name = "OfficeFileQuarantinePolicyError";
    this.code = code;
  }
}
function fail(code) { throw new OfficeFileQuarantinePolicyError(code); }
function record(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }
function iso(value, code) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) fail(code);
  return date.toISOString();
}

/**
 * Metadata-only quarantine record. It does not upload, store, scan, parse,
 * or certify the underlying bytes. storageKey must be generated server-side.
 */
export function createOfficeFileQuarantineRecord(input, {
  makeOpaqueId,
  now = Date.now(),
  retentionMilliseconds = DEFAULT_RETENTION_MS
} = {}) {
  if (!record(input) || !UUID.test(input.ownerUserId || "") ||
      !ID.test(input.sourceId || "") || !TYPES.has(input.sourceType) ||
      !Number.isSafeInteger(input.byteLength) || input.byteLength < 16 ||
      input.byteLength > MAX_BYTES || !SHA256.test(input.sha256 || "") ||
      typeof makeOpaqueId !== "function" ||
      !Number.isSafeInteger(retentionMilliseconds) || retentionMilliseconds < 60_000 ||
      retentionMilliseconds > MAX_RETENTION_MS) {
    fail("office_file_quarantine_request_invalid");
  }
  const fileId = makeOpaqueId();
  const storageKey = makeOpaqueId();
  if (!ID.test(fileId || "") || !ID.test(storageKey || "") || fileId === storageKey) {
    fail("office_file_quarantine_id_invalid");
  }
  const createdAt = iso(now, "office_file_quarantine_time_invalid");
  const expiresAt = new Date(Date.parse(createdAt) + retentionMilliseconds).toISOString();
  return Object.freeze({
    fileId,
    ownerUserId: input.ownerUserId,
    sourceId: input.sourceId,
    sourceType: input.sourceType,
    byteLength: input.byteLength,
    sha256: input.sha256,
    storageKey,
    status: "quarantined",
    createdAt,
    expiresAt,
    updatedAt: createdAt,
    safeErrorCode: null,
    storageStatus: "not_stored_contract_only",
    contentTrust: "untrusted",
    processingAllowed: false
  });
}

/**
 * Models safe lifecycle metadata only. A preflight pass never removes quarantine
 * or authorizes parsing; isolated parser authorization is a separate control.
 */
export function transitionOfficeFileQuarantine(file, action, input = {}) {
  if (!record(file) || !ID.test(file.fileId || "") ||
      !UUID.test(file.ownerUserId || "") || !TYPES.has(file.sourceType) ||
      !STATUSES.has(file.status) || !SHA256.test(file.sha256 || "")) {
    fail("office_file_quarantine_state_invalid");
  }
  const now = iso(input.now ?? Date.now(), "office_file_quarantine_time_invalid");
  if (TERMINAL.has(file.status)) fail("office_file_quarantine_terminal");
  const next = { ...file, updatedAt: now, processingAllowed: false };
  switch (action) {
    case "preflight_pass": {
      if (file.status !== "quarantined" ||
          !record(input.preflight) ||
          input.preflight.acceptedForQuarantine !== true ||
          input.preflight.processingStatus !== "preflight_only" ||
          input.preflight.parserRequired !== true ||
          input.preflight.byteLength !== file.byteLength) {
        fail("office_file_preflight_evidence_invalid");
      }
      next.status = "preflight_passed_quarantined";
      next.contentTrust = "untrusted";
      break;
    }
    case "reject":
      if (typeof input.safeErrorCode !== "string" || !ID.test(input.safeErrorCode)) {
        fail("office_file_rejection_code_invalid");
      }
      next.status = "rejected";
      next.safeErrorCode = input.safeErrorCode;
      break;
    case "expire":
      if (Date.parse(file.expiresAt) > Date.parse(now)) fail("office_file_retention_not_expired");
      next.status = "expired";
      break;
    case "delete":
      if (!["owner", "admin"].includes(input.actorRole) ||
          (input.actorRole === "owner" && input.actorUserId !== file.ownerUserId)) {
        fail("office_file_delete_forbidden");
      }
      next.status = "deleted";
      next.storageKey = null;
      next.storageStatus = "deletion_requested_not_performed";
      break;
    default:
      fail("office_file_quarantine_action_invalid");
  }
  return Object.freeze(next);
}

/**
 * Default-deny access decision. Admin receives metadata only; byte access is
 * owner-scoped. No worker or member-gallery capability is granted by this policy.
 */
export function authorizeOfficeFileAccess(file, {
  actorUserId,
  actorRole = "member",
  action = "read_metadata"
} = {}) {
  if (!record(file) || !UUID.test(file.ownerUserId || "") ||
      !["owner", "admin", "member", "worker", "member_gallery"].includes(actorRole) ||
      typeof actorUserId !== "string" || !UUID.test(actorUserId) ||
      !["read_metadata", "read_bytes", "process", "publish_member_media"].includes(action)) {
    return Object.freeze({ allowed: false, reason: "invalid_access_context" });
  }
  if (TERMINAL.has(file.status)) {
    return Object.freeze({ allowed: false, reason: "file_not_available" });
  }
  if (action === "read_metadata") {
    const allowed = actorRole === "admin" || actorUserId === file.ownerUserId;
    return Object.freeze({ allowed, reason: allowed ? "metadata_access_granted" : "owner_scope_required" });
  }
  if (action === "read_bytes") {
    const allowed = actorRole !== "admin" && actorRole !== "worker" &&
      actorRole !== "member_gallery" && actorUserId === file.ownerUserId;
    return Object.freeze({ allowed, reason: allowed ? "owner_byte_access_granted" : "private_file_owner_only" });
  }
  return Object.freeze({ allowed: false, reason: "separate_processing_or_publication_authorization_required" });
}

export const OFFICE_FILE_QUARANTINE_POLICY = Object.freeze({
  maxBytes: MAX_BYTES,
  defaultRetentionMilliseconds: DEFAULT_RETENTION_MS,
  maxRetentionMilliseconds: MAX_RETENTION_MS,
  allowedSourceTypes: Object.freeze(["pdf", "docx", "pptx"]),
  uploadEnabled: false,
  storageIntegrated: false,
  parserAccessEnabled: false,
  memberMediaPublicationEnabled: false
});
