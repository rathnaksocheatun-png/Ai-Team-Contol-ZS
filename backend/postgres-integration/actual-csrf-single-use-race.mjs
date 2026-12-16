import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import pg from "pg";
import { PostgresSessionService } from "../postgres-session-service.mjs";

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
const userId = randomUUID();
const authSubject = "phase285-" + randomUUID();
const now = Math.floor(Date.now() / 1000);
const service = new PostgresSessionService({
  pool,
  userStore: { async resolveVerifiedIdentity() { return userId; } },
  audience: "phase285-integration",
  now: () => now,
  lifetimeSeconds: 3600
});
const tokenHash = token => createHash("sha256").update(token, "utf8").digest("hex");

try {
  await pool.query("INSERT INTO app_users (id,auth_subject) VALUES ($1,$2)", [userId, authSubject]);

  const sessionToken = await service.issue({
    issuer: "https://issuer.example",
    subject: "csrf-single-use-race"
  });
  const csrfToken = await service.issueCsrfToken(sessionToken);
  assert.equal(typeof csrfToken, "string", "active session should receive a CSRF token");

  const outcomes = await Promise.all([
    service.consumeCsrfToken(sessionToken, csrfToken),
    service.consumeCsrfToken(sessionToken, csrfToken)
  ]);
  assert.deepEqual(outcomes.sort(), [false, true],
    "two concurrent consumers of the same CSRF token must produce exactly one success");

  const persisted = await pool.query(
    "SELECT csrf_token_hash FROM app_sessions WHERE token_hash=$1",
    [tokenHash(sessionToken)]
  );
  assert.equal(persisted.rows.length, 1, "the active session should remain persisted");
  assert.equal(persisted.rows[0].csrf_token_hash, null,
    "the winning consumer must atomically clear the persisted CSRF hash");

  assert.equal(await service.consumeCsrfToken(sessionToken, csrfToken), false,
    "a consumed CSRF token must not be replayable");

  process.stdout.write("Actual PostgreSQL concurrent CSRF single-use checks passed.\\n");
} finally {
  await pool.query("DELETE FROM app_users WHERE id=$1", [userId]).catch(() => {});
  await pool.end();
}
