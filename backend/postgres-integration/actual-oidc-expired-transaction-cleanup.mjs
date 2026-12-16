import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import pg from "pg";
import { PostgresOidcLoginTransactionStore } from "../postgres-oidc-login-transaction-store.mjs";

const { Pool } = pg;
const pool = new Pool({
  host: process.env.PGHOST,
  port: Number(process.env.PGPORT || 5432),
  user: process.env.PGUSER,
  password: process.env.PGPASSWORD,
  database: process.env.PGDATABASE,
  max: 8,
  connectionTimeoutMillis: 5000,
  idleTimeoutMillis: 5000
});
const masterKey = Buffer.alloc(32, 9).toString("base64");
const fixedNow = Date.now();
const store = new PostgresOidcLoginTransactionStore({ pool, masterKey, now: () => fixedNow });
const stateHashes = [];

function newStateHash() {
  const value = createHash("sha256").update(randomUUID()).digest("hex");
  stateHashes.push(value);
  return value;
}
async function seed(expiresAt) {
  const stateHash = newStateHash();
  await store.put({
    stateHash,
    nonce: randomUUID().replaceAll("-", "").repeat(2),
    codeVerifier: randomUUID().replaceAll("-", "").repeat(2),
    issuer: "https://issuer.example",
    createdAt: fixedNow - 60_000,
    expiresAt
  });
  return stateHash;
}
async function countRows(hashes) {
  const result = await pool.query(
    "SELECT count(*)::int AS count FROM oidc_login_transactions WHERE state_hash = ANY($1::char(64)[])",
    [hashes]
  );
  return result.rows[0].count;
}

try {
  const expired = [];
  for (let index = 0; index < 5; index++) expired.push(await seed(fixedNow));
  const live = await seed(fixedNow + 60_000);

  const deleted = await Promise.all([
    store.cleanupExpired({ limit: 2 }),
    store.cleanupExpired({ limit: 2 }),
    store.cleanupExpired({ limit: 2 })
  ]);
  assert.equal(deleted.reduce((sum, count) => sum + count, 0), 5,
    "concurrent bounded cleanup workers must delete every expired row exactly once");
  assert.equal(await countRows(expired), 0,
    "expired transactions must be removed");
  assert.equal(await countRows([live]), 1,
    "unexpired transactions must remain untouched");
  assert.equal(await store.cleanupExpired({ limit: 2 }), 0,
    "cleanup must be idempotent when no expired rows remain");

  process.stdout.write("Actual PostgreSQL bounded and concurrent OIDC expiry cleanup checks passed.\n");
} finally {
  if (stateHashes.length) {
    await pool.query(
      "DELETE FROM oidc_login_transactions WHERE state_hash = ANY($1::char(64)[])",
      [stateHashes]
    );
  }
  await pool.end();
}
