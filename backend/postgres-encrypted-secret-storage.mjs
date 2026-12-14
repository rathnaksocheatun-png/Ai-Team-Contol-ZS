const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const validRef = value => {
  if (typeof value !== "string" || !UUID.test(value)) throw new TypeError("secretRef must be a UUID.");
  return value;
};
const validRecord = value => {
  if (!value || typeof value !== "object" || value.version !== 1 ||
      value.algorithm !== "aes-256-gcm" ||
      typeof value.userId !== "string" || !UUID.test(value.userId) ||
      !["openai", "anthropic", "google", "deepseek", "xai"].includes(value.providerId) ||
      typeof value.iv !== "string" || typeof value.tag !== "string" ||
      typeof value.ciphertext !== "string") throw new TypeError("Encrypted secret record is invalid.");
  return value;
};

// Stores ciphertext only. The AES-GCM key remains in the application secret manager.
export class PostgresEncryptedSecretStorage {
  constructor({ pool }) {
    if (!pool || typeof pool.query !== "function") throw new TypeError("A PostgreSQL-compatible query pool is required.");
    this.pool = pool;
  }

  async put(secretRef, record) {
    const id = validRef(secretRef), row = validRecord(record);
    await this.pool.query(
      `INSERT INTO encrypted_provider_secrets
         (secret_ref, user_id, provider_id, version, algorithm, iv, auth_tag, ciphertext)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [id, row.userId, row.providerId, row.version, row.algorithm, row.iv, row.tag, row.ciphertext]
    );
  }

  async get(secretRef) {
    const id = validRef(secretRef);
    const result = await this.pool.query(
      `SELECT user_id, provider_id, version, algorithm, iv, auth_tag, ciphertext
       FROM encrypted_provider_secrets WHERE secret_ref=$1 LIMIT 1`,
      [id]
    );
    const row = result.rows?.[0];
    if (!row) return null;
    return Object.freeze({
      userId: row.user_id, providerId: row.provider_id, version: row.version,
      algorithm: row.algorithm, iv: row.iv, tag: row.auth_tag, ciphertext: row.ciphertext
    });
  }

  async delete(secretRef, binding = null) {
    const id = validRef(secretRef);
    if (!binding || typeof binding.userId !== "string" || !UUID.test(binding.userId) ||
        !["openai","anthropic","google","deepseek","xai"].includes(binding.providerId)) {
      throw new TypeError("Owner and provider binding are required for deletion.");
    }
    const result = await this.pool.query(
      "DELETE FROM encrypted_provider_secrets WHERE secret_ref=$1 AND user_id=$2 AND provider_id=$3 RETURNING secret_ref",
      [id, binding.userId, binding.providerId]
    );
    return Boolean(result.rows?.length);
  }
}
