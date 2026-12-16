import { createHmac } from "node:crypto";

const DEFAULT_POLICY = Object.freeze({
  login: Object.freeze({ limit: 12, windowMs: 60_000 }),
  callback: Object.freeze({ limit: 20, windowMs: 60_000 }),
  logout: Object.freeze({ limit: 30, windowMs: 60_000 }),
  default: Object.freeze({ limit: 60, windowMs: 60_000 })
});

const UPSERT_SQL = `
WITH expired AS (
  DELETE FROM auth_rate_limit_windows
  WHERE ctid IN (
    SELECT ctid
    FROM auth_rate_limit_windows
    WHERE expires_at <= to_timestamp($3 / 1000.0)
    ORDER BY expires_at
    LIMIT 100
  )
  RETURNING 1
),
rate AS (
  INSERT INTO auth_rate_limit_windows (
    client_key_sha256, action, window_started_at, request_count, expires_at
  )
  VALUES (
    $1, $2, to_timestamp($3 / 1000.0),
    1, to_timestamp(($3 + $4) / 1000.0)
  )
  ON CONFLICT (client_key_sha256, action, window_started_at)
  DO UPDATE SET request_count = auth_rate_limit_windows.request_count + 1
  RETURNING request_count
)
SELECT request_count FROM rate
`;

function validPolicy(value, name) {
  if (!value || typeof value !== "object" ||
      !Number.isSafeInteger(value.limit) || value.limit < 1 || value.limit > 10000 ||
      !Number.isSafeInteger(value.windowMs) || value.windowMs < 1000 || value.windowMs > 3600000) {
    throw new TypeError(name + " rate-limit policy is invalid.");
  }
  return Object.freeze({ limit: value.limit, windowMs: value.windowMs });
}

/**
 * Shared PostgreSQL fixed-window limiter.
 *
 * resolveClientKey MUST return an identity derived only from a trusted
 * transport/proxy source. Never trust arbitrary X-Forwarded-For or caller
 * supplied headers. Only an HMAC of the returned identity is persisted.
 * Database errors fail closed.
 */
export function createPostgresAuthRateLimiter({
  pool,
  resolveClientKey,
  keyMaterial,
  limits = {},
  now = () => Date.now()
} = {}) {
  if (!pool || typeof pool.query !== "function") {
    throw new TypeError("A PostgreSQL query pool is required.");
  }
  if (typeof resolveClientKey !== "function") {
    throw new TypeError("A trusted client identity resolver is required.");
  }
  if (typeof keyMaterial !== "string" || keyMaterial.length < 32 || keyMaterial.length > 4096) {
    throw new TypeError("A dedicated rate-limit HMAC key is required.");
  }
  if (!limits || typeof limits !== "object" || Array.isArray(limits)) {
    throw new TypeError("Rate-limit policies must be an object.");
  }
  const policies = Object.freeze(Object.fromEntries(
    Object.entries(limits).map(([name, policy]) => {
      if (!/^[a-z][a-z0-9_-]{0,63}$/.test(name) || name === "default") {
        throw new TypeError("Rate-limit action name is invalid.");
      }
      return [name, validPolicy(policy, name)];
    })
  ));
  const defaultPolicy = limits.default === undefined
    ? DEFAULT_POLICY.default
    : validPolicy(limits.default, "default");
  const actionPolicies = Object.freeze({
    login: limits.login === undefined ? DEFAULT_POLICY.login : validPolicy(limits.login, "login"),
    callback: limits.callback === undefined ? DEFAULT_POLICY.callback : validPolicy(limits.callback, "callback"),
    logout: limits.logout === undefined ? DEFAULT_POLICY.logout : validPolicy(limits.logout, "logout"),
    ...policies
  });

  return async function allowRequest({ request, action } = {}) {
    if (!request || typeof request !== "object" ||
        typeof action !== "string" || !/^[a-z][a-z0-9_-]{0,63}$/.test(action)) {
      return false;
    }
    let clientKey;
    try {
      clientKey = await resolveClientKey({ request, action });
    } catch {
      return false;
    }
    if (typeof clientKey !== "string" || !clientKey.trim() || clientKey.length > 512) {
      return false;
    }
    const current = now();
    if (!Number.isSafeInteger(current) || current < 0) return false;
    const policy = actionPolicies[action] ?? defaultPolicy;
    const windowStartedAt = Math.floor(current / policy.windowMs) * policy.windowMs;
    const windowExpiresAt = windowStartedAt + policy.windowMs;
    const clientKeyHash = createHmac("sha256", keyMaterial)
      .update(action, "utf8").update("\0", "utf8")
      .update(clientKey, "utf8").digest("hex");
    try {
      const result = await pool.query(UPSERT_SQL, [
        clientKeyHash, action, windowStartedAt, policy.windowMs
      ]);
      const count = Number(result.rows?.[0]?.request_count);
      return Number.isSafeInteger(count) && count >= 1 && count <= policy.limit;
    } catch {
      return false;
    }
  };
}
