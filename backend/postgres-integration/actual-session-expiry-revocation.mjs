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
const authSubject = "phase268-" + randomUUID();
const now = Math.floor(Date.now() / 1000);
const tokens = [];
const service = new PostgresSessionService({
  pool,
  userStore: { async resolveVerifiedIdentity() { return userId; } },
  audience: "phase268-integration",
  now: () => now,
  lifetimeSeconds: 3600
});
const tokenHash = token => createHash("sha256").update(token, "utf8").digest("hex");

try {
  await pool.query("INSERT INTO app_users (id,auth_subject) VALUES ($1,$2)", [userId, authSubject]);

  const expired = [];
  for (let index = 0; index < 5; index++) {
    const token = await service.issue({ issuer: "https://issuer.example", subject: "expired-" + index });
    tokens.push(token);
    expired.push(tokenHash(token));
  }
  const liveToken = await service.issue({ issuer: "https://issuer.example", subject: "live-session" });
  tokens.push(liveToken);

  const concurrentCsrfSession = await service.issue({ issuer: "https://issuer.example", subject: "concurrent-csrf-consumption" });
  tokens.push(concurrentCsrfSession);
  const concurrentCsrf = await service.issueCsrfToken(concurrentCsrfSession);
  assert.equal(typeof concurrentCsrf, "string", "active session should receive a CSRF token for concurrent consumption");
  const concurrentConsumptions = await Promise.all([
    service.consumeCsrfToken(concurrentCsrfSession, concurrentCsrf),
    service.consumeCsrfToken(concurrentCsrfSession, concurrentCsrf)
  ]);
  assert.equal(concurrentConsumptions.filter(Boolean).length, 1,
    "concurrent CSRF consumers must allow exactly one successful consumption");
  assert.equal(concurrentConsumptions.filter(value => value === false).length, 1,
    "the losing concurrent CSRF consumer must be rejected");
  const consumedCsrfRow = await pool.query(
    "SELECT csrf_token_hash FROM app_sessions WHERE token_hash=$1",
    [tokenHash(concurrentCsrfSession)]
  );
  assert.equal(consumedCsrfRow.rows[0].csrf_token_hash, null,
    "successful CSRF consumption must atomically clear the stored hash");

  const revokedToken = await service.issue({ issuer: "https://issuer.example", subject: "revoked-session" });
  tokens.push(revokedToken);
  const csrf = await service.issueCsrfToken(revokedToken);
  assert.equal(typeof csrf, "string", "active session should receive a CSRF token");
  assert.equal(await service.revoke(revokedToken), true, "session should be revocable");
  assert.equal(await service.verify(revokedToken), null, "revoked session must no longer verify");
  assert.equal(await service.consumeCsrfToken(revokedToken, csrf), false,
    "revoked session must not consume a previously issued CSRF token");

  // Keep expires_at strictly after issued_at while making each row expired.
  // The cleanup predicate uses <= now, so now - 1 is already expired.
  await pool.query(
    "UPDATE app_sessions SET issued_at=$2,expires_at=$3 WHERE token_hash = ANY($1::char(64)[])",
    [expired, now - 2, now - 1]
  );
  const deletedCounts = await Promise.all([
    service.cleanupExpired({ limit: 2 }),
    service.cleanupExpired({ limit: 2 }),
    service.cleanupExpired({ limit: 2 })
  ]);
  assert.equal(deletedCounts.reduce((sum, count) => sum + count, 0), 5,
    "concurrent bounded cleanup workers must remove every expired session exactly once");

  const expiredRows = await pool.query(
    "SELECT count(*)::int AS count FROM app_sessions WHERE token_hash = ANY($1::char(64)[])",
    [expired]
  );
  assert.equal(expiredRows.rows[0].count, 0, "expired sessions must be deleted");

  assert.ok(await service.verify(liveToken), "live session must remain valid");
  const revokedRows = await pool.query(
    "SELECT revoked_at,csrf_token_hash FROM app_sessions WHERE token_hash=$1",
    [tokenHash(revokedToken)]
  );
  assert.equal(revokedRows.rows.length, 1, "non-expired revoked session remains available for audit");
  assert.notEqual(revokedRows.rows[0].revoked_at, null);
  assert.equal(revokedRows.rows[0].csrf_token_hash, null,
    "revocation must clear the persisted CSRF token hash");

  process.stdout.write("Actual PostgreSQL session expiry cleanup and revocation checks passed.\\n");
} finally {
  await pool.query("DELETE FROM app_users WHERE id=$1", [userId]).catch(() => {});
  await pool.end();
}
