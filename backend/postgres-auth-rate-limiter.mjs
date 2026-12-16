import { createHash } from "node:crypto";

const ACTIONS = new Set(["login", "callback"]);
const DEFAULT_WINDOW_MS = 5 * 60 * 1000;
const DEFAULT_MAX_ATTEMPTS = 10;

function validatePositiveInteger(value, name, minimum, maximum) {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new RangeError(name + " is outside the allowed range.");
  }
  return value;
}

function digest(value) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/**
 * Creates a fixed-window authentication limiter backed by PostgreSQL.
 *
 * keyResolver must derive a stable identifier from a trusted transport or
 * edge adapter. This module deliberately does not trust forwarded headers.
 * Any storage or key-resolution failure rejects the authentication attempt.
 */
export function createPostgresAuthRateLimiter({
  pool,
  keyResolver,
  now = () => Date.now(),
  windowMs = DEFAULT_WINDOW_MS,
  maxAttempts = DEFAULT_MAX_ATTEMPTS
} = {}) {
  if (!pool || typeof pool.query !== "function") {
    throw new TypeError("A PostgreSQL query pool is required.");
  }
  if (typeof keyResolver !== "function") {
    throw new TypeError("A trusted authentication rate-limit key resolver is required.");
  }
  validatePositiveInteger(windowMs, "windowMs", 1000, 60 * 60 * 1000);
  validatePositiveInteger(maxAttempts, "maxAttempts", 1, 1000);

  return async function allowAuthenticationAttempt({ request, action } = {}) {
    if (!ACTIONS.has(action)) return false;

    let identity;
    try {
      identity = await keyResolver({ request, action });
    } catch {
      return false;
    }
    if (typeof identity !== "string" || !identity.trim() ||
        identity.length > 512 || /[\r\n]/.test(identity)) {
      return false;
    }

    const timestamp = now();
    if (!Number.isSafeInteger(timestamp) || timestamp < 0) return false;

    const bucketHash = digest(action + "|" + identity);
    const expiresAt = timestamp + windowMs * 2;
    try {
      const result = await pool.query(
        `INSERT INTO auth_rate_limit_buckets
           (bucket_hash, action, window_started_at_ms, attempt_count, expires_at_ms)
         VALUES ($1, $2, $3, 1, $4)
         ON CONFLICT (bucket_hash, action) DO UPDATE SET
           window_started_at_ms = CASE
             WHEN auth_rate_limit_buckets.window_started_at_ms <= $3 - $5
             THEN $3
             ELSE auth_rate_limit_buckets.window_started_at_ms
           END,
           attempt_count = CASE
             WHEN auth_rate_limit_buckets.window_started_at_ms <= $3 - $5
             THEN 1
             ELSE auth_rate_limit_buckets.attempt_count + 1
           END,
           expires_at_ms = CASE
             WHEN auth_rate_limit_buckets.window_started_at_ms <= $3 - $5
             THEN $4
             ELSE auth_rate_limit_buckets.expires_at_ms
           END
         RETURNING attempt_count`,
        [bucketHash, action, timestamp, expiresAt, windowMs]
      );
      const attempts = result.rows?.[0]?.attempt_count;
      return Number.isSafeInteger(Number(attempts)) &&
        Number(attempts) >= 1 && Number(attempts) <= maxAttempts;
    } catch {
      return false;
    }
  };
}
