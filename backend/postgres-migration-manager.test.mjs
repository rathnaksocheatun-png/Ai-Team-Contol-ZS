import test from "node:test";
import assert from "node:assert/strict";
import { createPostgresMigrationManager } from "./postgres-migration-manager.mjs";

function fakePool({ applied = [], failSql = null, hasTable = true } = {}) {
  const state = { applied: [...applied], queries: [], released: 0, tableCreated: hasTable };
  const client = {
    async query(sql, params = []) {
      state.queries.push({ sql, params });
      if (sql === "SELECT pg_advisory_lock($1)" || sql === "SELECT pg_advisory_unlock($1)" || sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK") return { rows: [] };
      if (sql === "SELECT to_regclass('schema_migrations') AS table_name") {
        return { rows: [{ table_name: state.tableCreated ? "schema_migrations" : null }] };
      }
      if (sql.includes("CREATE TABLE IF NOT EXISTS schema_migrations")) {
        state.tableCreated = true;
        return { rows: [] };
      }
      if (sql.startsWith("SELECT version, checksum")) return { rows: state.applied };
      if (sql.startsWith("INSERT INTO schema_migrations")) { state.applied.push({ version: params[0], checksum: params[1], applied_at: "now" }); return { rows: [] }; }
      if (failSql && sql === failSql) throw new Error("simulated migration failure");
      return { rows: [] };
    },
    release() { state.released++; }
  };
  return { state, pool: { async connect() { return client; } } };
}
const migrations = [{ version: "001_core.sql", sql: "CREATE TABLE example(id int);" }, { version: "002_more.sql", sql: "ALTER TABLE example ADD COLUMN value text;" }];

test("status reports pending migrations without applying or creating schema objects", async () => {
  const { pool, state } = fakePool({ hasTable: false });
  const manager = createPostgresMigrationManager({ pool, migrations });
  const result = await manager.status();
  assert.deepEqual(result.pending, ["001_core.sql", "002_more.sql"]);
  assert.equal(result.metadataTableExists, false);
  assert.equal(state.applied.length, 0);
  assert.equal(state.tableCreated, false);
  assert.equal(state.queries.some(query => query.sql.includes("CREATE TABLE")), false);
});
test("status reads an existing migration ledger without changing it", async () => {
  const { pool, state } = fakePool({ applied: [{ version: "001_core.sql", checksum: "wrong" }] });
  const manager = createPostgresMigrationManager({ pool, migrations });
  const result = await manager.status();
  assert.equal(result.metadataTableExists, true);
  assert.deepEqual(result.drift, ["001_core.sql"]);
  assert.equal(state.queries.some(query => query.sql.includes("CREATE TABLE")), false);
});
test("apply requires explicit confirmation and applies each migration transactionally", async () => {
  const { pool, state } = fakePool({ hasTable: false });
  const manager = createPostgresMigrationManager({ pool, migrations });
  await assert.rejects(manager.applyPending(), /confirm: true/);
  const result = await manager.applyPending({ confirm: true });
  assert.deepEqual(result.applied, ["001_core.sql", "002_more.sql"]);
  assert.ok(state.queries.filter(q => q.sql === "BEGIN").length >= 1);
  assert.ok(state.queries.filter(q => q.sql === "COMMIT").length >= 1);
  assert.equal(state.released, 1);
});
test("stops and rolls back when a migration fails", async () => {
  const { pool, state } = fakePool({ failSql: migrations[1].sql });
  const manager = createPostgresMigrationManager({ pool, migrations });
  await assert.rejects(manager.applyPending({ confirm: true }), /simulated migration failure/);
  assert.equal(state.queries.filter(q => q.sql === "ROLLBACK").length, 1);
  assert.equal(state.queries.filter(q => q.sql === "COMMIT").length, 1);
});
test("detects checksum drift and refuses to apply later migrations", async () => {
  const { pool } = fakePool({ applied: [{ version: "001_core.sql", checksum: "wrong" }] });
  const manager = createPostgresMigrationManager({ pool, migrations });
  const state = await manager.status();
  assert.deepEqual(state.drift, ["001_core.sql"]);
  await assert.rejects(manager.applyPending({ confirm: true }), /checksum drift/);
});
test("detects unknown migration records and rejects malformed catalogs", async () => {
  const { pool } = fakePool({ applied: [{ version: "000_old.sql", checksum: "abc" }] });
  const manager = createPostgresMigrationManager({ pool, migrations });
  assert.deepEqual((await manager.status()).unknown, ["000_old.sql"]);
  await assert.rejects(manager.applyPending({ confirm: true }), /Unknown applied migrations/);
  assert.throws(() => createPostgresMigrationManager({ pool, migrations: [{ version: "../unsafe.sql", sql: "SELECT 1" }] }), /Invalid migration/);
});

test("rejects incomplete or out-of-sequence migration catalogs", () => {
  const { pool } = fakePool();
  assert.throws(() => createPostgresMigrationManager({ pool, migrations: [migrations[1]] }), /complete and sequential/);
  assert.throws(() => createPostgresMigrationManager({ pool, migrations: [{ version: "001_first.sql", sql: "SELECT 1" }, { version: "003_third.sql", sql: "SELECT 3" }] }), /complete and sequential/);
});
