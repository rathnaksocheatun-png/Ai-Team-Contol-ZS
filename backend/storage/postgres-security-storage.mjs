const SESSION_TABLE = "aitcc_sessions";
const OAUTH_TABLE = "aitcc_oauth_transactions";

function validatePool(pool) {
  if (!pool || typeof pool.query !== "function") {
    throw new TypeError("A PostgreSQL-compatible pool with query() is required.");
  }
}

function makeStorage(pool, table, ownerField) {
  return Object.freeze({
    async putIfAbsent(key, value, ttlMs) {
      if (typeof key !== "string" || key.length < 1 || key.length > 256) throw new TypeError("Invalid storage key.");
      if (!Number.isSafeInteger(ttlMs) || ttlMs < 1 || ttlMs > 86_400_000) throw new TypeError("TTL must be between 1 ms and 24 hours.");
      const result = await pool.query(
        `INSERT INTO ${table} (key, record, expires_at)
         VALUES ($1, $2::jsonb, NOW() + ($3 * INTERVAL '1 millisecond'))
         ON CONFLICT (key) DO NOTHING
         RETURNING key`,
        [key, JSON.stringify(value), ttlMs]
      );
      return result.rowCount === 1;
    },

    async get(key) {
      const result = await pool.query(
        `SELECT record FROM ${table} WHERE key = $1 AND expires_at > NOW()`,
        [key]
      );
      return result.rows[0]?.record ?? null;
    },

    async take(key) {
      const result = await pool.query(
        `DELETE FROM ${table} WHERE key = $1 RETURNING record`,
        [key]
      );
      return result.rows[0]?.record ?? null;
    },

    async [ownerField.method](key, expectedValue) {
      const result = await pool.query(
        `DELETE FROM ${table}
         WHERE key = $1 AND record->>'${ownerField.column}' = $2 AND expires_at > NOW()
         RETURNING record`,
        [key, expectedValue]
      );
      return result.rows[0]?.record ?? null;
    }
  });
}

/**
 * PostgreSQL-backed, multi-instance-safe storage adapters for the existing
 * session and OAuth services. Atomic compare-and-delete is performed by one
 * SQL DELETE statement, not by a read followed by a delete.
 *
 * Apply migrations/001_security_storage.sql before using these adapters.
 * The caller owns the pool lifecycle and must use TLS and restricted DB roles.
 */
export function createPostgresSecurityStorage({ pool }) {
  validatePool(pool);
  return Object.freeze({
    sessions: makeStorage(pool, SESSION_TABLE, { method: "takeIfOwner", column: "ownerId" }),
    oauthTransactions: makeStorage(pool, OAUTH_TABLE, { method: "takeIfSession", column: "sessionId" })
  });
}
