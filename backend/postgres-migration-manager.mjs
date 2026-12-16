import { createHash } from "node:crypto";

const LOCK_KEY = 741920221;
const TABLE_SQL = `CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  checksum CHAR(64) NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
)`;

function normalizeMigrations(migrations) {
  if (!Array.isArray(migrations)) throw new TypeError("Migrations must be an array.");
  const sorted = [...migrations].sort((a, b) => a.version.localeCompare(b.version));
  const seen = new Set();
  for (const item of sorted) {
    if (!item || typeof item.version !== "string" || !/^\\d{3}_[a-z0-9_]+\\.sql$/.test(item.version) || typeof item.sql !== "string" || !item.sql.trim()) throw new TypeError("Invalid migration definition.");
    if (seen.has(item.version)) throw new TypeError("Duplicate migration version.");
    seen.add(item.version);
  }
  for (let index = 0; index < sorted.length; index++) {
    const expected = String(index + 1).padStart(3, "0");
    if (sorted[index].version.slice(0, 3) !== expected) throw new TypeError("Migration catalog must be complete and sequential from 001.");
  }
  return sorted.map(item => Object.freeze({ version: item.version, sql: item.sql, checksum: createHash("sha256").update(item.sql, "utf8").digest("hex") }));
}

export function createPostgresMigrationManager({ pool, migrations }) {
  if (!pool || typeof pool.connect !== "function") throw new TypeError("A PostgreSQL pool with connect() is required.");
  const catalog = normalizeMigrations(migrations);

  async function withLock(operation) {
    const client = await pool.connect();
    let locked = false;
    try {
      await client.query("SELECT pg_advisory_lock($1)", [LOCK_KEY]);
      locked = true;
      return await operation(client);
    } finally {
      if (locked) { try { await client.query("SELECT pg_advisory_unlock($1)", [LOCK_KEY]); } catch {} }
      client.release();
    }
  }

  async function ensureTable(client) { await client.query(TABLE_SQL); }

  async function readApplied(client) {
    const result = await client.query("SELECT version, checksum, applied_at FROM schema_migrations ORDER BY version");
    return new Map((result.rows ?? []).map(row => [row.version, row]));
  }

  async function status() {
    return withLock(async client => {
      // Status is deliberately read-only: never create schema_migrations just
      // to inspect a database. A missing ledger means no migrations are
      // recorded yet; applyPending remains the separately confirmed writer.
      const existence = await client.query("SELECT to_regclass('schema_migrations') AS table_name");
      if (!existence.rows?.[0]?.table_name) {
        return Object.freeze({
          pending: catalog.map(item => item.version),
          drift: [],
          unknown: [],
          applied: [],
          metadataTableExists: false
        });
      }
      const applied = await readApplied(client);
      const known = new Set(catalog.map(item => item.version));
      const pending = catalog.filter(item => !applied.has(item.version)).map(item => item.version);
      const drift = catalog.filter(item => applied.has(item.version) && applied.get(item.version).checksum !== item.checksum).map(item => item.version);
      const unknown = [...applied.keys()].filter(version => !known.has(version));
      return Object.freeze({ pending, drift, unknown, applied: [...applied.keys()], metadataTableExists: true });
    });
  }

  async function applyPending({ confirm = false } = {}) {
    if (confirm !== true) throw new Error("Explicit confirm: true is required to apply database migrations.");
    return withLock(async client => {
      await ensureTable(client);
      const applied = await readApplied(client);
      const known = new Set(catalog.map(item => item.version));
      const unknown = [...applied.keys()].filter(version => !known.has(version));
      if (unknown.length) throw new Error("Unknown applied migrations require manual review.");
      const drift = catalog.filter(item => applied.has(item.version) && applied.get(item.version).checksum !== item.checksum);
      if (drift.length) throw new Error("Applied migration checksum drift requires manual review.");
      const completed = [];
      for (const item of catalog) {
        if (applied.has(item.version)) continue;
        await client.query("BEGIN");
        try {
          await client.query(item.sql);
          await client.query("INSERT INTO schema_migrations(version, checksum) VALUES ($1, $2)", [item.version, item.checksum]);
          await client.query("COMMIT");
          completed.push(item.version);
        } catch (error) {
          try { await client.query("ROLLBACK"); } catch {}
          throw error;
        }
      }
      return Object.freeze({ applied: completed });
    });
  }

  return Object.freeze({ status, applyPending });
}
