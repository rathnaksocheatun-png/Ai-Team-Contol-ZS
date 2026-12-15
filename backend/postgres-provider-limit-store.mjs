const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PROVIDERS = new Set(["openai","anthropic","google","deepseek","xai"]);
const STATUSES = new Set(["available","paused_rate_limit","paused_quota","billing_error","authentication_error","provider_unavailable","unknown"]);
const SOURCES = new Set(["successful_request","provider_response","observed_failure","non_retryable_error","unknown_observation","trusted_recovery_signal"]);
const CATEGORIES = new Set(["rate_limited","quota_exceeded","billing_error","authentication","request_rejected","provider_unavailable","network","timeout","other"]);

function uuid(value, name) {
  if (typeof value !== "string" || !UUID.test(value)) throw new TypeError(name + " must be a UUID.");
  return value;
}
function timestamp(value, name) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new TypeError(name + " is invalid.");
  return date.toISOString();
}
function mapState(row) {
  return Object.freeze({
    profileId: row.profile_id, userId: row.user_id, providerId: row.provider_id,
    status: row.status, source: row.source,
    observedAt: new Date(row.observed_at).toISOString(),
    retryAt: row.retry_at ? new Date(row.retry_at).toISOString() : null,
    lastErrorCategory: row.last_error_category ?? null
  });
}

export class PostgresProviderLimitStore {
  constructor({ pool }) {
    if (!pool || typeof pool.connect !== "function" || typeof pool.query !== "function") {
      throw new TypeError("A PostgreSQL pool with query() and connect() is required.");
    }
    this.pool = pool;
  }

  async recordObservation({ userId, profileId, providerId, state, correlationId = null, attemptNumber = 1 }) {
    const owner = uuid(userId, "userId");
    const profile = uuid(profileId, "profileId");
    if (!PROVIDERS.has(providerId)) throw new TypeError("providerId is unsupported.");
    if (!state || !STATUSES.has(state.status) || !SOURCES.has(state.source)) throw new TypeError("Provider state is invalid.");
    if (state.lastErrorCategory != null && !CATEGORIES.has(state.lastErrorCategory)) throw new TypeError("Error category is invalid.");
    const observedAt = timestamp(state.observedAt, "observedAt");
    const retryAt = state.retryAt == null ? null : timestamp(state.retryAt, "retryAt");
    if (correlationId != null && (typeof correlationId !== "string" || correlationId.length < 1 || correlationId.length > 128)) {
      throw new TypeError("correlationId is invalid.");
    }
    if (!Number.isInteger(attemptNumber) || attemptNumber < 1 || attemptNumber > 20) throw new TypeError("attemptNumber is invalid.");

    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const owned = await client.query(
        "SELECT id FROM provider_profiles WHERE id=$1 AND user_id=$2 AND provider_id=$3 FOR UPDATE",
        [profile, owner, providerId]
      );
      if (!owned.rows?.length) {
        const error = new Error("Provider profile not found.");
        error.statusCode = 404;
        throw error;
      }
      const saved = await client.query(
        "INSERT INTO provider_limit_states (profile_id,user_id,provider_id,status,source,observed_at,retry_at,last_error_category,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,now()) ON CONFLICT (profile_id) DO UPDATE SET status=EXCLUDED.status,source=EXCLUDED.source,observed_at=EXCLUDED.observed_at,retry_at=EXCLUDED.retry_at,last_error_category=EXCLUDED.last_error_category,updated_at=now() WHERE provider_limit_states.user_id=EXCLUDED.user_id RETURNING profile_id,user_id,provider_id,status,source,observed_at,retry_at,last_error_category",
        [profile, owner, providerId, state.status, state.source, observedAt, retryAt, state.lastErrorCategory ?? null]
      );
      if (!saved.rows?.length) throw new Error("Provider limit state ownership conflict.");
      await client.query(
        "INSERT INTO provider_limit_events (user_id,profile_id,provider_id,status,source,error_category,retry_at,correlation_id,attempt_number,observed_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
        [owner, profile, providerId, state.status, state.source, state.lastErrorCategory ?? null, retryAt, correlationId, attemptNumber, observedAt]
      );
      await client.query("COMMIT");
      return mapState(saved.rows[0]);
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch {}
      throw error;
    } finally {
      client.release();
    }
  }

  async getForProfile(userId, profileId) {
    const result = await this.pool.query(
      "SELECT profile_id,user_id,provider_id,status,source,observed_at,retry_at,last_error_category FROM provider_limit_states WHERE user_id=$1 AND profile_id=$2 LIMIT 1",
      [uuid(userId, "userId"), uuid(profileId, "profileId")]
    );
    return result.rows?.[0] ? mapState(result.rows[0]) : null;
  }

  async listForUser(userId, limit = 50) {
    const bounded = Math.min(Math.max(Number(limit) || 50, 1), 100);
    const result = await this.pool.query(
      "SELECT profile_id,user_id,provider_id,status,source,observed_at,retry_at,last_error_category FROM provider_limit_states WHERE user_id=$1 ORDER BY observed_at DESC LIMIT $2",
      [uuid(userId, "userId"), bounded]
    );
    return (result.rows ?? []).map(mapState);
  }

  async listEventsForProfile(userId, profileId, limit = 50) {
    const bounded = Math.min(Math.max(Number(limit) || 50, 1), 100);
    const result = await this.pool.query(
      "SELECT profile_id,provider_id,status,source,error_category,retry_at,correlation_id,attempt_number,observed_at,created_at FROM provider_limit_events WHERE user_id=$1 AND profile_id=$2 ORDER BY created_at DESC LIMIT $3",
      [uuid(userId, "userId"), uuid(profileId, "profileId"), bounded]
    );
    return (result.rows ?? []).map(row => Object.freeze({
      profileId: row.profile_id, providerId: row.provider_id, status: row.status,
      source: row.source, errorCategory: row.error_category ?? null,
      retryAt: row.retry_at ? new Date(row.retry_at).toISOString() : null,
      correlationId: row.correlation_id ?? null, attemptNumber: row.attempt_number,
      observedAt: new Date(row.observed_at).toISOString(),
      createdAt: new Date(row.created_at).toISOString()
    }));
  }
}
