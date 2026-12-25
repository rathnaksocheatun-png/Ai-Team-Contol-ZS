import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const KEY_BYTES = 32;
const MAX_SECRET_BYTES = 16 * 1024;
const PROVIDERS = new Set(["openai", "anthropic", "google", "deepseek", "xai", "github"]);

function validateKey(key) {
  if (!Buffer.isBuffer(key) || key.length !== KEY_BYTES) {
    throw new TypeError("Encryption key must be a 32-byte Buffer.");
  }
}

function validateContext({ ownerId, providerId, credentialId }) {
  for (const [name, value] of Object.entries({ ownerId, providerId, credentialId })) {
    if (typeof value !== "string" || value.length < 1 || value.length > 256 || /[\u0000-\u001f\u007f]/.test(value)) {
      throw new TypeError(name + " must be a non-empty identifier of at most 256 characters.");
    }
  }
  if (!PROVIDERS.has(providerId)) throw new TypeError("Unsupported provider identifier.");
  return Buffer.from(JSON.stringify({ version: 1, ownerId, providerId, credentialId }), "utf8");
}

function decodeBase64Url(value, name, expectedLength) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new TypeError("Invalid encrypted credential " + name + ".");
  }
  const decoded = Buffer.from(value, "base64url");
  if (decoded.toString("base64url") !== value || (expectedLength !== undefined && decoded.length !== expectedLength)) {
    throw new TypeError("Invalid encrypted credential " + name + ".");
  }
  return decoded;
}

export function encryptProviderSecret({ secret, key, ownerId, providerId, credentialId }) {
  validateKey(key);
  const aad = validateContext({ ownerId, providerId, credentialId });
  if (typeof secret !== "string" || Buffer.byteLength(secret, "utf8") < 1 || Buffer.byteLength(secret, "utf8") > MAX_SECRET_BYTES) {
    throw new TypeError("Provider credential must be a non-empty string no larger than 16 KiB.");
  }

  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: 16 });
  cipher.setAAD(aad);
  const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return Object.freeze({
    version: 1,
    algorithm: ALGORITHM,
    iv: iv.toString("base64url"),
    ciphertext: ciphertext.toString("base64url"),
    authTag: cipher.getAuthTag().toString("base64url")
  });
}

export function decryptProviderSecret({ envelope, key, ownerId, providerId, credentialId }) {
  validateKey(key);
  const aad = validateContext({ ownerId, providerId, credentialId });
  if (!envelope || typeof envelope !== "object" || envelope.version !== 1 || envelope.algorithm !== ALGORITHM) {
    throw new TypeError("Unsupported encrypted credential envelope.");
  }
  const iv = decodeBase64Url(envelope.iv, "IV", 12);
  const ciphertext = decodeBase64Url(envelope.ciphertext, "ciphertext");
  const authTag = decodeBase64Url(envelope.authTag, "authentication tag", 16);
  try {
    const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: 16 });
    decipher.setAAD(aad);
    decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  } catch {
    throw new Error("Unable to decrypt provider credential.");
  }
}

export function rotateProviderSecretEnvelope({ envelope, oldKey, newKey, ownerId, providerId, credentialId }) {
  validateKey(oldKey);
  validateKey(newKey);
  const secret = decryptProviderSecret({ envelope, key: oldKey, ownerId, providerId, credentialId });
  return encryptProviderSecret({ secret, key: newKey, ownerId, providerId, credentialId });
}
