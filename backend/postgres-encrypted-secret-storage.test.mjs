import test from "node:test";
import assert from "node:assert/strict";
import { PostgresEncryptedSecretStorage } from "./postgres-encrypted-secret-storage.mjs";
const ref = "123e4567-e89b-42d3-a456-426614174000";
const owner = "123e4567-e89b-42d3-a456-426614174001";
const record = { version: 1, algorithm: "aes-256-gcm", userId: owner, providerId: "openai", iv: "aXY=", tag: "dGFn", ciphertext: "Y2lwaGVydGV4dA==" };

test("writes only encrypted payload fields with parameterized SQL", async () => {
  let call;
  const store = new PostgresEncryptedSecretStorage({ pool: { async query(...args) { call = args; return { rows: [] }; } } });
  await store.put(ref, record);
  assert.match(call[0], /INSERT INTO encrypted_provider_secrets/);
  assert.deepEqual(call[1], [ref, owner, "openai", 1, "aes-256-gcm", "aXY=", "dGFn", "Y2lwaGVydGV4dA=="]);
  assert.equal(call[0].includes(record.ciphertext), false);
});
test("reads a secret record by opaque reference and maps database fields", async () => {
  const store = new PostgresEncryptedSecretStorage({ pool: { async query(sql, values) {
    assert.match(sql, /WHERE secret_ref=\$1/); assert.deepEqual(values, [ref]);
    return { rows: [{ user_id: owner, provider_id: "openai", version: 1, algorithm: "aes-256-gcm", iv: "aXY=", auth_tag: "dGFn", ciphertext: "Y2lwaGVydGV4dA==" }] };
  } } });
  assert.deepEqual(await store.get(ref), record);
});
test("deletes by parameterized opaque reference", async () => {
  const store = new PostgresEncryptedSecretStorage({ pool: { async query(sql, values) {
    assert.match(sql, /DELETE FROM encrypted_provider_secrets/); assert.deepEqual(values, [ref, owner, "openai"]); return { rows: [{ secret_ref: ref }] };
  } } });
  assert.equal(await store.delete(ref,{userId:owner,providerId:"openai"}), true);
});
test("rejects malformed references and plaintext-shaped records", async () => {
  const store = new PostgresEncryptedSecretStorage({ pool: { async query() { throw Error("should not run"); } } });
  await assert.rejects(() => store.get("not-a-uuid"), /UUID/);
  await assert.rejects(() => store.put(ref, { ...record, ciphertext: undefined }), /invalid/);
});

test("accepts xAI encrypted secret records without storing plaintext", async () => {
  const store = new PostgresEncryptedSecretStorage({ pool: { async query(sql, values) { assert.match(sql, /INSERT INTO encrypted_provider_secrets/); assert.equal(values[2], "xai"); return { rows: [] }; } } });
  await store.put(ref, { ...record, providerId: "xai" });
});
