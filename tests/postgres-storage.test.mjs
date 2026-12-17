import test from "node:test";
import assert from "node:assert/strict";
import {
  createPostgresStorage,
  createGitHubIdentityStore,
  createProviderCredentialStore,
  createPrivateTrainingStore,
  createPostgresRateLimitStore,
  ensurePostgresSchema
} from "../backend/storage/postgres.mjs";

function fakePool() {
  const calls = [];
  return {
    calls,
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (sql.includes("RETURNING payload")) return { rowCount: 0, rows: [] };
      if (sql.includes("RETURNING record_key")) return { rowCount: 1, rows: [{ record_key: params[0] }] };
      if (sql.includes("RETURNING request_count")) return { rowCount: 1, rows: [{ request_count: 1 }] };
      if (sql.includes("RETURNING account_id") || sql.includes("RETURNING credential_id") || sql.includes("RETURNING note_id")) return { rowCount: 1, rows: [{ id: "x" }] };
      if (sql.startsWith("SELECT")) return { rowCount: 0, rows: [] };
      return { rowCount: 0, rows: [] };
    }
  };
}

test("Postgres ephemeral adapter uses namespaced keys and insert-if-absent", async () => {
  const pool = fakePool();
  const storage = createPostgresStorage({ pool, namespace: "oauth" });
  assert.equal(await storage.putIfAbsent("state-hash", { sessionId: "s" }, 60000), true);
  assert.equal(pool.calls[0].params[0], "oauth:state-hash");
  assert.match(pool.calls[0].sql, /ON CONFLICT \(record_key\) DO UPDATE/);
  assert.match(pool.calls[0].sql, /expires_at <= now\(\)/);
});

test("OAuth and session consumption use single-statement owner-bound deletes", async () => {
  const pool = fakePool();
  const storage = createPostgresStorage({ pool, namespace: "session" });
  await storage.takeIfSession("state", "session-id");
  await storage.takeIfOwner("session", "owner-id");
  assert.match(pool.calls[0].sql, /DELETE FROM .*payload->>'sessionId' = \$2/);
  assert.match(pool.calls[1].sql, /DELETE FROM .*payload->>'ownerId' = \$2/);
});

test("identity, provider credential, and private training stores scope every query by owner", async () => {
  const pool = fakePool();
  const identities = createGitHubIdentityStore({ pool });
  const credentials = createProviderCredentialStore({ pool });
  const training = createPrivateTrainingStore({ pool });
  await identities.list("user-a");
  await credentials.list("user-a");
  await training.list("user-a");
  for (const call of pool.calls) {
    assert.ok(call.params.includes("user-a"));
  }
});

test("schema creates owner-scoped durable stores and expiry index", async () => {
  const pool = fakePool();
  await ensurePostgresSchema(pool);
  assert.ok(pool.calls.some(call => call.sql.includes("aitcc_ephemeral_records")));
  assert.ok(pool.calls.some(call => call.sql.includes("aitcc_github_identities")));
  assert.ok(pool.calls.some(call => call.sql.includes("aitcc_provider_credentials")));
  assert.ok(pool.calls.some(call => call.sql.includes("aitcc_private_training")));
  assert.ok(pool.calls.some(call => call.sql.includes("aitcc_tasks_id_owner_uidx")));
  assert.ok(pool.calls.some(call => call.sql.includes("aitcc_task_audit_owner_task_fk")));
  const ownerConstraint = pool.calls.find(call => call.sql.includes("aitcc_task_audit_owner_task_fk"));
  assert.ok(ownerConstraint.sql.includes("DO $$"));
  assert.ok(ownerConstraint.sql.includes("END;\n    $$;"));
});


test("Postgres rate limiter uses atomic bounded increments and hashed scope keys", async () => {
  const pool = fakePool();
  const storage = createPostgresRateLimitStore({ pool });
  const result = await storage.consume("a".repeat(64), 5, 60_000);
  assert.equal(result.allowed, true);
  assert.match(pool.calls[0].sql, /ON CONFLICT \(scope_key\) DO UPDATE/);
  assert.match(pool.calls[0].sql, /request_count < \$2/);
  assert.equal(pool.calls[0].params[1], 5);
  assert.equal(pool.calls[0].params[2], 60_000);
});

test("schema includes durable rate-limit storage and expiry cleanup index", async () => {
  const pool = fakePool();
  await ensurePostgresSchema(pool);
  assert.ok(pool.calls.some(call => call.sql.includes("aitcc_rate_limits")));
  assert.ok(pool.calls.some(call => call.sql.includes("aitcc_rate_limits_expiry_idx")));
});
