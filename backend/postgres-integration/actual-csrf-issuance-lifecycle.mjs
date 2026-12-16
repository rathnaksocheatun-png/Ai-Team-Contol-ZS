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
const authSubject = "phase287-" + randomUUID();
let now = 100000;
const service = new PostgresSessionService({
  pool,
  userStore: { async resolveVerifiedIdentity() { return userId; } },
  audience: "phase287-integration",
  now: () => now,
  lifetimeSeconds: 3600,
  makeToken: (() => {
    let counter = 0;
    return () => "phase287-token-" + String(++counter).padStart(32, "0");
  })()
});
const tokenHash = token => createHash("sha256").update(token, "utf8").digest("hex");

try {
  await pool.query("INSERT INTO app_users (id,auth_subject) VALUES ($1,$2)", [userId, authSubject]);

  const revokedSession = await service.issue({
    issuer: "https://issuer.example",
    subject: "revoked-csrf-session"
  });
  assert.equal(await service.revoke(revokedSession), true,
    "the test session should be revoked");
  assert.equal(await service.issueCsrfToken(revokedSession), null,
    "a revoked session must not receive a new CSRF token");

  const expiredSession = await service.issue({
    issuer: "https://issuer.example",
    subject: "expired-csrf-session"
  });
  now += 3600;
  assert.equal(await service.issueCsrfToken(expiredSession), null,
    "a session at its exact expiry boundary must not receive a CSRF token");

  const liveSession = await service.issue({
    issuer: "https://issuer.example",
    subject: "live-csrf-session"
  });
  const liveCsrf = await service.issueCsrfToken(liveSession);
  assert.equal(typeof liveCsrf, "string",
    "an active, unexpired session should receive a CSRF token");

  const persisted = await pool.query(
    "SELECT token_hash,revoked_at,expires_at,csrf_token_hash FROM app_sessions WHERE token_hash = ANY($1::char(64)[])",
    [[tokenHash(liveSession), tokenHash(revokedSession), tokenHash(expiredSession)]]
  );
  assert.equal(persisted.rows.length, 3,
    "all three sessions should remain persisted for lifecycle assertions");
  const byTokenHash = new Map(persisted.rows.map(row => [row.token_hash.trim(), row]));
  assert.notEqual(byTokenHash.get(tokenHash(liveSession)).csrf_token_hash, null,
    "the active session should retain its issued CSRF token hash");
  assert.notEqual(byTokenHash.get(tokenHash(revokedSession)).revoked_at, null,
    "the revoked session should remain marked revoked");
  assert.equal(byTokenHash.get(tokenHash(revokedSession)).csrf_token_hash, null,
    "revoked sessions must not retain a CSRF token hash");
  assert.ok(Number(byTokenHash.get(tokenHash(expiredSession)).expires_at) <= now,
    "the expiry fixture must be at or beyond its expiry boundary");
  assert.equal(byTokenHash.get(tokenHash(expiredSession)).csrf_token_hash, null,
    "expired sessions must not receive or retain a CSRF token hash");

  process.stdout.write("Actual PostgreSQL CSRF issuance lifecycle checks passed.\\n");
} finally {
  await pool.query("DELETE FROM app_users WHERE id=$1", [userId]).catch(() => {});
  await pool.end();
}
