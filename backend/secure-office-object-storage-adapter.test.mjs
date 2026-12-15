import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  createSecureOfficeObjectStorageAdapter,
  SECURE_OFFICE_OBJECT_STORAGE_CONTRACT
} from "./secure-office-object-storage-adapter.mjs";

const owner = "11111111-1111-4111-8111-111111111111";
const fileId = "file_opaque_01";
const sourceType = "pdf";
const bytes = new TextEncoder().encode("%PDF-1.7\n" + "sample-content-".repeat(8) + "\n%%EOF");
const sha = value => "sha256:" + createHash("sha256").update(value).digest("hex");

function fixture({ tamperMetadata = false, tamperPlaintext = false, createConflict = false } = {}) {
  const objects = new Map();
  const driver = {
    privateBucket: true,
    async putPrivate({ objectKey, bytes: storedBytes, ifAbsent, metadata }) {
      if (createConflict || (ifAbsent && objects.has(objectKey))) return { created: false };
      objects.set(objectKey, {
        bytes: new Uint8Array(storedBytes),
        metadata: { ...metadata, ...(tamperMetadata ? { ownerUserId: "22222222-2222-4222-8222-222222222222" } : {}) }
      });
      return { created: true };
    },
    async getPrivate({ objectKey }) {
      const found = objects.get(objectKey);
      if (!found) return null;
      return { bytes: new Uint8Array(found.bytes), metadata: { ...found.metadata } };
    },
    async deletePrivate({ objectKey }) {
      return { deleted: objects.delete(objectKey) };
    }
  };
  const envelopeCrypto = {
    activeKeyVersion: "key-v1",
    async encrypt(plain) {
      const ciphertext = new Uint8Array(plain.length + 1);
      ciphertext[0] = 0x5a;
      ciphertext.set(plain, 1);
      return { ciphertext, keyVersion: "key-v1", algorithm: "test-envelope-v1" };
    },
    async decrypt(ciphertext) {
      if (tamperPlaintext) ciphertext[ciphertext.length - 1] ^= 0xff;
      return ciphertext.slice(1);
    }
  };
  return { adapter: createSecureOfficeObjectStorageAdapter({ driver, envelopeCrypto }), objects };
}

test("stores encrypted bytes in private object namespace and returns safe metadata", async () => {
  const { adapter, objects } = fixture();
  const result = await adapter.put({ ownerUserId: owner, fileId, sourceType, bytes, expectedSha256: sha(bytes) });
  assert.equal(result.stored, true);
  assert.equal(result.encrypted, true);
  assert.equal(result.sha256, sha(bytes));
  assert.equal(result.storageKey, fileId);
  assert.equal("objectKey" in result, false);
  assert.equal(objects.size, 1);
  const stored = [...objects.values()][0];
  assert.notDeepEqual(stored.bytes, bytes);
  assert.equal(stored.metadata.ownerUserId, owner);
  assert.equal(SECURE_OFFICE_OBJECT_STORAGE_CONTRACT.enabled, false);
});

test("retrieves, decrypts, and rechecks plaintext digest", async () => {
  const { adapter } = fixture();
  await adapter.put({ ownerUserId: owner, fileId, sourceType, bytes, expectedSha256: sha(bytes) });
  const recovered = await adapter.get({ ownerUserId: owner, fileId, sourceType, expectedSha256: sha(bytes) });
  assert.deepEqual(recovered, bytes);
});

test("rejects digest mismatch before storage", async () => {
  const { adapter, objects } = fixture();
  await assert.rejects(adapter.put({
    ownerUserId: owner, fileId, sourceType, bytes, expectedSha256: "sha256:" + "0".repeat(64)
  }), { code: "office_storage_digest_mismatch" });
  assert.equal(objects.size, 0);
});

test("rejects a non-private driver and missing envelope encryption", () => {
  assert.throws(() => createSecureOfficeObjectStorageAdapter({
    driver: { privateBucket: false, putPrivate() {}, getPrivate() {}, deletePrivate() {} },
    envelopeCrypto: { activeKeyVersion: "v1", encrypt() {}, decrypt() {} }
  }), { code: "office_storage_private_driver_required" });
  assert.throws(() => createSecureOfficeObjectStorageAdapter({
    driver: { privateBucket: true, putPrivate() {}, getPrivate() {}, deletePrivate() {} }
  }), { code: "office_storage_envelope_crypto_required" });
});

test("rejects duplicate object creation rather than overwriting", async () => {
  const { adapter } = fixture({ createConflict: true });
  await assert.rejects(adapter.put({
    ownerUserId: owner, fileId, sourceType, bytes, expectedSha256: sha(bytes)
  }), { code: "office_storage_object_create_failed" });
});

test("rejects object metadata owned by another account", async () => {
  const { adapter } = fixture({ tamperMetadata: true });
  await assert.rejects(adapter.put({
    ownerUserId: owner, fileId, sourceType, bytes, expectedSha256: sha(bytes)
  }).then(() => adapter.get({
    ownerUserId: owner, fileId, sourceType, expectedSha256: sha(bytes)
  })), { code: "office_storage_object_metadata_mismatch" });
});

test("rejects corrupted plaintext after decryption", async () => {
  const { adapter } = fixture({ tamperPlaintext: true });
  await adapter.put({ ownerUserId: owner, fileId, sourceType, bytes, expectedSha256: sha(bytes) });
  await assert.rejects(adapter.get({
    ownerUserId: owner, fileId, sourceType, expectedSha256: sha(bytes)
  }), { code: "office_storage_plaintext_integrity_failed" });
});

test("deletes only the owner-scoped object key and confirms deletion", async () => {
  const { adapter, objects } = fixture();
  await adapter.put({ ownerUserId: owner, fileId, sourceType, bytes, expectedSha256: sha(bytes) });
  const result = await adapter.remove({ ownerUserId: owner, fileId });
  assert.equal(result.deleted, true);
  assert.equal(objects.size, 0);
});
