import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { decryptProviderSecret, encryptProviderSecret } from "../backend/security/provider-secret-envelope.mjs";

const context = {
  ownerId: "user-123",
  providerId: "openai",
  credentialId: "credential-456"
};

test("encrypts and decrypts a provider secret with its owner-bound context", () => {
  const key = randomBytes(32);
  const envelope = encryptProviderSecret({ ...context, key, secret: "test-provider-secret" });
  assert.equal(envelope.version, 1);
  assert.equal(envelope.algorithm, "aes-256-gcm");
  assert.equal(decryptProviderSecret({ ...context, key, envelope }), "test-provider-secret");
  assert.ok(!Object.values(envelope).includes("test-provider-secret"));
});

test("uses a fresh nonce for each encryption", () => {
  const key = randomBytes(32);
  const first = encryptProviderSecret({ ...context, key, secret: "same-secret" });
  const second = encryptProviderSecret({ ...context, key, secret: "same-secret" });
  assert.notEqual(first.iv, second.iv);
  assert.notEqual(first.ciphertext, second.ciphertext);
});

test("rejects tampering and context substitution", () => {
  const key = randomBytes(32);
  const envelope = encryptProviderSecret({ ...context, key, secret: "sensitive-value" });
  const changed = { ...envelope, ciphertext: (envelope.ciphertext[0] === "A" ? "B" : "A") + envelope.ciphertext.slice(1) };
  assert.throws(() => decryptProviderSecret({ ...context, key, envelope: changed }), /Unable to decrypt/);
  assert.throws(() => decryptProviderSecret({ ...context, ownerId: "another-user", key, envelope }), /Unable to decrypt/);
  assert.throws(() => decryptProviderSecret({ ...context, providerId: "xai", key, envelope }), /Unable to decrypt/);
  assert.throws(() => decryptProviderSecret({ ...context, credentialId: "other-credential", key, envelope }), /Unable to decrypt/);
});

test("rejects invalid keys, providers, and malformed envelopes", () => {
  const key = randomBytes(32);
  assert.throws(() => encryptProviderSecret({ ...context, key: Buffer.alloc(16), secret: "secret" }), /32-byte/);
  assert.throws(() => encryptProviderSecret({ ...context, providerId: "unknown", key, secret: "secret" }), /Unsupported provider/);
  assert.throws(() => encryptProviderSecret({ ...context, key, secret: "" }), /non-empty/);
  assert.throws(() => decryptProviderSecret({ ...context, key, envelope: { version: 2 } }), /Unsupported/);
  assert.throws(() => decryptProviderSecret({ ...context, key, envelope: { version: 1, algorithm: "aes-256-gcm", iv: "bad!", ciphertext: "AA", authTag: "AA" } }), /IV/);
});

test("encrypts and decrypts a GitHub OAuth access token", () => {
  const key = randomBytes(32);
  const githubContext = { ownerId: "github:42", providerId: "github", credentialId: "account:42:access" };
  const envelope = encryptProviderSecret({ ...githubContext, key, secret: "ghu-private-token" });
  assert.equal(decryptProviderSecret({ ...githubContext, key, envelope }), "ghu-private-token");
  assert.throws(() => decryptProviderSecret({
    ...githubContext, credentialId: "account:99:access", key, envelope
  }), /Unable to decrypt/);
});

test("encrypts GitHub OAuth tokens with a dedicated identity context", () => {
  const key = randomBytes(32);
  const githubContext = { ownerId: "github:42", providerId: "github", credentialId: "account:42:access" };
  const envelope = encryptProviderSecret({ ...githubContext, key, secret: "ghu-private-token" });
  assert.equal(decryptProviderSecret({ ...githubContext, key, envelope }), "ghu-private-token");
  assert.throws(() => decryptProviderSecret({
    ...githubContext, credentialId: "account:99:access", key, envelope
  }), /Unable to decrypt/);
});
test("rotates encrypted provider secret envelopes to a new key with identical AAD context", async () => {
  const { rotateProviderSecretEnvelope } = await import("../backend/security/provider-secret-envelope.mjs");
  const oldKey = randomBytes(32);
  const newKey = randomBytes(32);
  const original = encryptProviderSecret({ ...context, key: oldKey, secret: "rotatable-test-secret" });
  const rotated = rotateProviderSecretEnvelope({ ...context, envelope: original, oldKey, newKey });
  assert.notEqual(rotated.iv, original.iv);
  assert.notEqual(rotated.ciphertext, original.ciphertext);
  assert.equal(decryptProviderSecret({ ...context, key: newKey, envelope: rotated }), "rotatable-test-secret");
  assert.throws(() => decryptProviderSecret({ ...context, key: oldKey, envelope: rotated }), /Unable to decrypt/);
  assert.throws(() => rotateProviderSecretEnvelope({ ...context, ownerId: "other", envelope: original, oldKey, newKey }), /Unable to decrypt/);
});
