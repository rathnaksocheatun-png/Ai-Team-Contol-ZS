import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  createConfiguredPostgresPool,
  createProviderCredentialStore,
  ensurePostgresSchema
} from "../backend/storage/postgres.mjs";
import {
  decryptProviderSecret,
  encryptProviderSecret
} from "../backend/security/provider-secret-envelope.mjs";

const connectionString = process.env.AITCC_TEST_DATABASE_URL;

test("real PostgreSQL stores encrypted provider credentials with strict owner isolation", {
  skip: !connectionString
}, async () => {
  const pool = await createConfiguredPostgresPool({ connectionString });
  const store = createProviderCredentialStore({ pool });
  const ownerId = "integration:credential-owner:" + randomUUID();
  const otherOwnerId = "integration:credential-other:" + randomUUID();
  const credentialId = "default";
  const key = Buffer.alloc(32, 17);
  const secret = "integration-provider-secret-" + randomUUID();

  try {
    await ensurePostgresSchema(pool);
    const envelope = encryptProviderSecret({
      secret,
      key,
      ownerId,
      providerId: "openai",
      credentialId
    });

    await store.upsert({
      ownerId,
      providerId: "openai",
      credentialId,
      envelope
    });

    const stored = await store.get(ownerId, "openai", credentialId);
    assert.deepEqual(stored, envelope);
    assert.equal(JSON.stringify(stored).includes(secret), false);
    assert.equal(decryptProviderSecret({
      envelope: stored,
      key,
      ownerId,
      providerId: "openai",
      credentialId
    }), secret);

    // A different account cannot enumerate, retrieve, or delete this credential.
    assert.deepEqual(await store.list(otherOwnerId), []);
    assert.equal(await store.get(otherOwnerId, "openai", credentialId), null);
    assert.equal(await store.remove(otherOwnerId, "openai", credentialId), false);

    const listed = await store.list(ownerId);
    assert.equal(listed.length, 1);
    assert.equal(listed[0].provider_id, "openai");
    assert.equal(listed[0].credential_id, credentialId);
    assert.equal(Object.hasOwn(listed[0], "encrypted_secret"), false);

    // Authenticated encryption binds the ciphertext to its owner/provider/credential.
    assert.throws(() => decryptProviderSecret({
      envelope: stored,
      key,
      ownerId: otherOwnerId,
      providerId: "openai",
      credentialId
    }), /Unable to decrypt provider credential/);

    assert.equal(await store.remove(ownerId, "openai", credentialId), true);
    assert.equal(await store.get(ownerId, "openai", credentialId), null);
  } finally {
    await pool.query(
      "DELETE FROM aitcc_provider_credentials WHERE owner_id IN ($1, $2)",
      [ownerId, otherOwnerId]
    ).catch(() => {});
    await pool.end();
  }
});
