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
const authSubject = "phase288-" + randomUUID();
const service = new PostgresSessionService({
  pool,
  userStore: { async resolveVerifiedIdentity() { return userId; } },
  audience: "phase288-integration",
  lifetimeSeconds: 3600
});
const tokenHash = token => createHash("sha256").update(token, "utf8").digest("hex");

try {
  await pool.query("INSERT INTO app_users (id,auth_subject) VALUES ($1,$2)", [userId, authSubject]);

  for (let index = 0; index < 25; index += 1) {
    const sessionToken = await service.issue({
      issuer: "https://issuer.example",
      subject: "csrf-revoke-race-" + index
    });

    const [issuedCsrf, revoked] = await Promise.all([
      service.issueCsrfToken(sessionToken),
      service.revoke(sessionToken)
    ]);

    assert.ok(issuedCsrf === null || typeof issuedCsrf === "string",
      "CSRF issuance must return either a token or null during a revocation race");
    assert.equal(revoked, true, "the concurrent revocation must succeed");

    const persisted = await pool.query(
      "SELECT revoked_at,csrf_token_hash FROM app_sessions WHERE token_hash=$1",
      [tokenHash(sessionToken)]
    );
    assert.equal(persisted.rows.length, 1, "the revoked session should remain available for assertion");
    assert.notEqual(persisted.rows[0].revoked_at, null,
      "the session must remain revoked after concurrent CSRF issuance");
    assert.equal(persisted.rows[0].csrf_token_hash, null,
      "revocation must clear any CSRF token regardless of update ordering");
  }

  const sequentialToken = await service.issue({
    issuer: "https://issuer.example",
    subject: "csrf-revoke-before-issue"
  });
  assert.equal(await service.revoke(sequentialToken), true,
    "the sequential fixture should be revoked");
  assert.equal(await service.issueCsrfToken(sequentialToken), null,
    "CSRF issuance after completed revocation must be rejected");

  process.stdout.write("Actual PostgreSQL CSRF issuance/revocation race checks passed.\\n");
} finally {
  await pool.query("DELETE FROM app_users WHERE id=$1", [userId]).catch(() => {});
  await pool.end();
}
