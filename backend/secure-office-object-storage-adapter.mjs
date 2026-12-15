import { createHash } from "node:crypto";

const MAX_BYTES = 50 * 1024 * 1024;
const TYPES = new Set(["pdf", "docx", "pptx"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const OPAQUE_ID = /^[A-Za-z0-9_-]{1,128}$/;
const SHA256 = /^sha256:[a-f0-9]{64}$/;

export class SecureOfficeObjectStorageError extends Error {
  constructor(code) {
    super(code);
    this.name = "SecureOfficeObjectStorageError";
    this.code = code;
  }
}
function fail(code) { throw new SecureOfficeObjectStorageError(code); }
function isBytes(value) { return value instanceof Uint8Array; }
function digest(bytes) { return "sha256:" + createHash("sha256").update(bytes).digest("hex"); }
function copyBytes(bytes) { return new Uint8Array(bytes); }

function validateDependencies({ driver, envelopeCrypto }) {
  if (!driver || typeof driver.putPrivate !== "function" ||
      typeof driver.getPrivate !== "function" || typeof driver.deletePrivate !== "function" ||
      driver.privateBucket !== true) {
    fail("office_storage_private_driver_required");
  }
  if (!envelopeCrypto || typeof envelopeCrypto.encrypt !== "function" ||
      typeof envelopeCrypto.decrypt !== "function" ||
      typeof envelopeCrypto.activeKeyVersion !== "string" ||
      !OPAQUE_ID.test(envelopeCrypto.activeKeyVersion)) {
    fail("office_storage_envelope_crypto_required");
  }
}

/**
 * Provider-neutral adapter. The injected driver must enforce private ACLs,
 * conditional object creation, TLS, and server-side authorization. The
 * injected envelopeCrypto must use authenticated encryption with managed keys.
 * This module never accepts credentials or public URLs.
 */
export function createSecureOfficeObjectStorageAdapter({
  driver,
  envelopeCrypto,
  maxBytes = MAX_BYTES
} = {}) {
  validateDependencies({ driver, envelopeCrypto });
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1024 || maxBytes > MAX_BYTES) {
    fail("office_storage_limit_invalid");
  }

  async function put({ ownerUserId, fileId, sourceType, bytes, expectedSha256 }) {
    if (!UUID.test(ownerUserId || "") || !OPAQUE_ID.test(fileId || "") ||
        !TYPES.has(sourceType) || !isBytes(bytes) || bytes.byteLength < 16 ||
        bytes.byteLength > maxBytes || !SHA256.test(expectedSha256 || "")) {
      fail("office_storage_put_request_invalid");
    }
    const plain = copyBytes(bytes);
    const actualSha256 = digest(plain);
    if (actualSha256 !== expectedSha256) fail("office_storage_digest_mismatch");

    const encrypted = await envelopeCrypto.encrypt(plain, {
      associatedData: { ownerUserId, fileId, sourceType },
      keyVersion: envelopeCrypto.activeKeyVersion
    });
    if (!encrypted || !isBytes(encrypted.ciphertext) ||
        encrypted.ciphertext.byteLength < 1 ||
        encrypted.ciphertext.byteLength > maxBytes + 64 * 1024 ||
        encrypted.keyVersion !== envelopeCrypto.activeKeyVersion ||
        typeof encrypted.algorithm !== "string" || encrypted.algorithm.length > 64) {
      fail("office_storage_encryption_result_invalid");
    }

    const objectKey = "quarantine/" + ownerUserId + "/" + fileId;
    const result = await driver.putPrivate({
      objectKey,
      bytes: copyBytes(encrypted.ciphertext),
      ifAbsent: true,
      contentType: "application/octet-stream",
      metadata: {
        ownerUserId,
        fileId,
        sourceType,
        plaintextSha256: actualSha256,
        keyVersion: encrypted.keyVersion,
        algorithm: encrypted.algorithm
      }
    });
    if (!result || result.created !== true) fail("office_storage_object_create_failed");
    return Object.freeze({
      stored: true,
      storageKey: fileId,
      ownerUserId,
      fileId,
      sourceType,
      byteLength: plain.byteLength,
      sha256: actualSha256,
      encrypted: true,
      keyVersion: encrypted.keyVersion,
      algorithm: encrypted.algorithm
    });
  }

  async function get({ ownerUserId, fileId, sourceType, expectedSha256 }) {
    if (!UUID.test(ownerUserId || "") || !OPAQUE_ID.test(fileId || "") ||
        !TYPES.has(sourceType) || !SHA256.test(expectedSha256 || "")) {
      fail("office_storage_get_request_invalid");
    }
    const objectKey = "quarantine/" + ownerUserId + "/" + fileId;
    const stored = await driver.getPrivate({ objectKey });
    if (!stored || !isBytes(stored.bytes) || !stored.metadata ||
        stored.metadata.ownerUserId !== ownerUserId ||
        stored.metadata.fileId !== fileId ||
        stored.metadata.sourceType !== sourceType ||
        stored.metadata.plaintextSha256 !== expectedSha256) {
      fail("office_storage_object_metadata_mismatch");
    }
    const plaintext = await envelopeCrypto.decrypt(copyBytes(stored.bytes), {
      associatedData: { ownerUserId, fileId, sourceType },
      keyVersion: stored.metadata.keyVersion,
      algorithm: stored.metadata.algorithm
    });
    if (!isBytes(plaintext) || plaintext.byteLength < 16 ||
        plaintext.byteLength > maxBytes || digest(plaintext) !== expectedSha256) {
      fail("office_storage_plaintext_integrity_failed");
    }
    return copyBytes(plaintext);
  }

  async function remove({ ownerUserId, fileId }) {
    if (!UUID.test(ownerUserId || "") || !OPAQUE_ID.test(fileId || "")) {
      fail("office_storage_delete_request_invalid");
    }
    const objectKey = "quarantine/" + ownerUserId + "/" + fileId;
    const result = await driver.deletePrivate({ objectKey });
    if (!result || result.deleted !== true) fail("office_storage_delete_unconfirmed");
    return Object.freeze({ deleted: true, ownerUserId, fileId });
  }

  return Object.freeze({ put, get, remove, maxBytes, encryptedAtRestRequired: true });
}

export const SECURE_OFFICE_OBJECT_STORAGE_CONTRACT = Object.freeze({
  enabled: false,
  providerConfigured: false,
  privateBucketRequired: true,
  envelopeEncryptionRequired: true,
  tlsRequired: true,
  publicUrlsAllowed: false,
  clientCredentialsAllowed: false,
  maxBytes: MAX_BYTES
});
