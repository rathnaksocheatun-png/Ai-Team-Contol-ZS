import test from "node:test";
import assert from "node:assert/strict";
import { createPostgresSecurityStorage } from "../backend/storage/postgres-security-storage.mjs";

function createFakePool() {
  const tables = new Map([
    ["aitcc_sessions", new Map()],
    ["aitcc_oauth_transactions", new Map()]
  ]);
  const statements = [];
  return {
    statements,
    async query(sql, params) {
      statements.push({ sql, params });
      const tableName = sql.match(/(?:INTO|FROM) (aitcc_sessions|aitcc_oauth_transactions)/)?.[1];
      assert.ok(tableName, "query must target an allow-listed table");
      const table = tables.get(tableName);
      if (sql.includes("INSERT INTO")) {
        if (table.has(params[0])) return { rowCount: 0, rows: [] };
        table.set(params[0], { record: JSON.parse(params[1]), expiresAt: Date.now() + params[2] });
        return { rowCount: 1, rows: [{ key: params[0] }] };
      }
      if (sql.includes("SELECT record")) {
        const value = table.get(params[0]);
        return { rowCount: value && value.expiresAt > Date.now() ? 1 : 0, rows: value && value.expiresAt > Date.now() ? [{ record: value.record }] : [] };
      }
      if (sql.includes("DELETE")) {
        const value = table.get(params[0]);
        if (!value) return { rowCount: 0, rows: [] };
        if (sql.includes("record->>'ownerId'") && value.record.ownerId !== params[1]) return { rowCount: 0, rows: [] };
        if (sql.includes("record->>'sessionId'") && value.record.sessionId !== params[1]) return { rowCount: 0, rows: [] };
        if (sql.includes("expires_at > NOW()") && value.expiresAt <= Date.now()) return { rowCount: 0, rows: [] };
        table.delete(params[0]);
        return { rowCount: 1, rows: [{ record: value.record }] };
      }
      throw new Error("Unexpected SQL in test fake.");
    }
  };
}

test("creates session and OAuth adapters with atomic insert-if-absent", async () => {
  const pool = createFakePool();
  const storage = createPostgresSecurityStorage({ pool });
  const session = { ownerId: "user-1", expiresAt: Date.now() + 60_000, csrfSecret: "secret" };
  assert.equal(await storage.sessions.putIfAbsent("session-hash", session, 60_000), true);
  assert.equal(await storage.sessions.putIfAbsent("session-hash", session, 60_000), false);
  const oauth = { sessionId: "browser-session", codeVerifier: "verifier" };
  assert.equal(await storage.oauthTransactions.putIfAbsent("state-hash", oauth, 600_000), true);
  assert.equal(await storage.oauthTransactions.putIfAbsent("state-hash", oauth, 600_000), false);
});

test("session reads and owner-bound rotation use atomic SQL compare-and-delete", async () => {
  const pool = createFakePool();
  const storage = createPostgresSecurityStorage({ pool }).sessions;
  const record = { ownerId: "user-a", expiresAt: Date.now() + 60_000 };
  await storage.putIfAbsent("session-hash", record, 60_000);
  assert.deepEqual(await storage.get("session-hash"), record);
  assert.equal(await storage.takeIfOwner("session-hash", "user-b"), null);
  assert.deepEqual(await storage.takeIfOwner("session-hash", "user-a"), record);
  assert.equal(await storage.get("session-hash"), null);
  const deleteSql = pool.statements.find(item => item.sql.includes("record->>'ownerId'")).sql;
  assert.match(deleteSql, /DELETE FROM aitcc_sessions[\s\S]*record->>'ownerId' = \$2[\s\S]*RETURNING record/);
});

test("OAuth transaction consume is session-bound and atomic", async () => {
  const pool = createFakePool();
  const storage = createPostgresSecurityStorage({ pool }).oauthTransactions;
  const record = { sessionId: "session-one", codeVerifier: "verifier" };
  await storage.putIfAbsent("oauth-state-hash", record, 600_000);
  assert.equal(await storage.takeIfSession("oauth-state-hash", "session-two"), null);
  assert.deepEqual(await storage.takeIfSession("oauth-state-hash", "session-one"), record);
  assert.equal(await storage.takeIfSession("oauth-state-hash", "session-one"), null);
  const deleteSql = pool.statements.find(item => item.sql.includes("record->>'sessionId'")).sql;
  assert.match(deleteSql, /DELETE FROM aitcc_oauth_transactions[\s\S]*record->>'sessionId' = \$2[\s\S]*expires_at > NOW\(\)/);
});

test("rejects invalid pool and TTL values", async () => {
  assert.throws(() => createPostgresSecurityStorage({ pool: {} }), /query/);
  const storage = createPostgresSecurityStorage({ pool: createFakePool() }).sessions;
  await assert.rejects(storage.putIfAbsent("key", {}, 0), /TTL/);
});
