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
const fixedNow = 2_000_000;
const store = new PostgresOidcLoginTransactionStore({ pool, masterKey, now: () => fixedNow });
const stateHashes = [];

function newStateHash() {
  const value = createHash("sha256").update(randomUUID()).digest("hex");
  stateHashes.push(value);
  return value;
}

async function seed({ expiresAt = fixedNow + 60_000 } = {}) {
  const stateHash = newStateHash();
  const item = {
    stateHash,
    nonce: randomUUID().replaceAll("-", "").repeat(2),
    codeVerifier: randomUUID().replaceAll("-", "").repeat(2),
    issuer: "https://issuer.example",
    createdAt: fixedNow - 1_000,
    expiresAt
  };
  await store.put(item);
  return item;
}

async function remaining(stateHash) {
  const result = await pool.query(
    "SELECT count(*)::int AS count FROM oidc_login_transactions WHERE state_hash=$1",
    [stateHash]
  );
  return result.rows[0].count;
}

try {
  const live = await seed();
  const liveResult = await store.consume({ stateHash: live.stateHash });
  assert.equal(liveResult?.codeVerifier, live.codeVerifier,
    "a non-expired transaction must return its decrypted PKCE verifier");
  assert.equal(await remaining(live.stateHash), 0,
    "a successfully consumed transaction must be deleted");

  const expired = await seed({ expiresAt: fixedNow });
  assert.equal(await store.consume({ stateHash: expired.stateHash }), null,
    "a transaction at its exact expiry boundary must not be returned");
  assert.equal(await remaining(expired.stateHash), 0,
    "an expired transaction must still be atomically deleted");

  const replay = await seed();
  const [first, second] = await Promise.all([
    store.consume({ stateHash: replay.stateHash }),
    store.consume({ stateHash: replay.stateHash })
  ]);
  assert.equal([first, second].filter(Boolean).length, 1,
    "concurrent consumers must return transaction data exactly once");
  assert.equal(await remaining(replay.stateHash), 0,
    "concurrent consumption must leave no transaction row");

  const invalidClock = await seed();
  const invalidClockStore = new PostgresOidcLoginTransactionStore({
    pool, masterKey, now: () => Number.NaN
  });
  await assert.rejects(
    () => invalidClockStore.consume({ stateHash: invalidClock.stateHash }),
    /clock unavailable/
  );
  assert.equal(await remaining(invalidClock.stateHash), 1,
    "an invalid clock must fail closed without deleting the transaction");

  process.stdout.write("Actual PostgreSQL OIDC transaction expiry and single-use checks passed.\n");
} finally {
  if (stateHashes.length) {
    await pool.query(
      "DELETE FROM oidc_login_transactions WHERE state_hash = ANY($1::char(64)[])",
      [stateHashes]
    );
  }
  await pool.end();
}
