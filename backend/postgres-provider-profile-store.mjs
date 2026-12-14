const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const STATUSES = new Set(["configured_unverified", "ready", "disabled", "error"]);
const ownerId = value => {
  if (typeof value !== "string" || !UUID.test(value)) throw new TypeError("userId must be a UUID.");
  return value;
};
const profileId = value => {
  if (typeof value !== "string" || !UUID.test(value)) throw new TypeError("profile id must be a UUID.");
  return value;
};
const dateValue = value => value instanceof Date ? value.toISOString() : new Date(value).toISOString();
const mapRow = row => ({
  billingMode: row.billing_mode ?? "unknown",
  id: row.id,
  providerId: row.provider_id,
  model: row.model_id,
  secretRef: row.secret_ref,
  status: row.status,
  enabled: row.enabled,
  createdAt: dateValue(row.created_at),
  updatedAt: dateValue(row.updated_at)
});

export class PostgresProviderProfileStore {
  constructor({ pool }) {
    if (!pool || typeof pool.query !== "function") throw new TypeError("A PostgreSQL-compatible query pool is required.");
    this.pool = pool;
  }

  async save(userId, profile) {
    const owner = ownerId(userId);
    profileId(profile?.id);
    if (!["openai", "anthropic", "google", "deepseek", "xai"].includes(profile.providerId)) throw new TypeError("Unsupported provider.");
    if (typeof profile.model !== "string" || !profile.model.trim() || profile.model.length > 128) throw new TypeError("model is invalid.");
    if (typeof profile.secretRef !== "string" || !profile.secretRef.trim() || profile.secretRef.length > 256) throw new TypeError("secretRef is invalid.");
    if (!["unknown", "free_tier", "paid"].includes(profile.billingMode ?? "unknown")) throw new TypeError("billingMode is invalid.");
    if (!STATUSES.has(profile.status) || typeof profile.enabled !== "boolean") throw new TypeError("Profile state is invalid.");
    const result = await this.pool.query(
      `INSERT INTO provider_profiles
         (id, user_id, provider_id, model_id, secret_ref, billing_mode, status, enabled, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (id) DO UPDATE SET
         provider_id=EXCLUDED.provider_id, model_id=EXCLUDED.model_id,
         secret_ref=EXCLUDED.secret_ref, billing_mode=EXCLUDED.billing_mode, status=EXCLUDED.status,
         enabled=EXCLUDED.enabled, updated_at=EXCLUDED.updated_at
       WHERE provider_profiles.user_id=EXCLUDED.user_id
       RETURNING id`,
      [profile.id, owner, profile.providerId, profile.model, profile.secretRef,
       profile.billingMode ?? "unknown", profile.status, profile.enabled, profile.createdAt, profile.updatedAt]
    );
    if (!result.rows?.length) throw new Error("Provider profile ownership conflict.");
    return true;
  }

  async get(userId, id) {
    const result = await this.pool.query(
      `SELECT id, provider_id, model_id, secret_ref, billing_mode, status, enabled, created_at, updated_at
       FROM provider_profiles WHERE user_id=$1 AND id=$2 LIMIT 1`,
      [ownerId(userId), profileId(id)]
    );
    return result.rows?.[0] ? mapRow(result.rows[0]) : null;
  }

  async list(userId) {
    const result = await this.pool.query(
      `SELECT id, provider_id, model_id, secret_ref, billing_mode, status, enabled, created_at, updated_at
       FROM provider_profiles WHERE user_id=$1 ORDER BY created_at DESC`,
      [ownerId(userId)]
    );
    return (result.rows ?? []).map(mapRow);
  }

  async delete(userId, id) {
    const result = await this.pool.query(
      "DELETE FROM provider_profiles WHERE user_id=$1 AND id=$2 RETURNING id",
      [ownerId(userId), profileId(id)]
    );
    return Boolean(result.rows?.length);
  }
}
