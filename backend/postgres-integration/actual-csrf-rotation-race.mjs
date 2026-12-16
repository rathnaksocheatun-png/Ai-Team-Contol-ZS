import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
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
const authSubject = "phase286-" + randomUUID();
const now = Math.floor(Date.now() / 1000);

let holdNextSelect = false;
let observedSelect;
let releaseSelect;
const selectObserved = new Promise(resolve => { observedSelect = resolve; });
const selectRelease = new Promise(resolve => { releaseSelect = resolve; });
const controlledPool = {
  async query(...args) {
    const result = await pool.query(...args);
    if (holdNextSelect && typeof args[0] === "string" &&
        args[0].includes("SELECT csrf_token_hash FROM app_sessions")) {
      holdNextSelect = false;
      observedSelect();
      await selectRelease;
    }
    return result;
  }
};
const service = new PostgresSessionService({
  pool: controlledPool,
  userStore: { async resolveVerifiedIdentity() { return userId; } },
  audience: "phase286-integration",
  now: () => now,
  lifetimeSeconds: 3600
});

try {
  await pool.query("INSERT INTO app_users (id,auth_subject) VALUES ($1,$2)", [userId, authSubject]);
  const sessionToken = await service.issue({
    issuer: "https://issuer.example",
    subject: "csrf-rotation-race"
  });
  const originalToken = await service.issueCsrfToken(sessionToken);
  assert.equal(typeof originalToken, "string", "active session should receive an initial CSRF token");

  holdNextSelect = true;
  const pendingOldConsumer = service.consumeCsrfToken(sessionToken, originalToken);
  await selectObserved;

  const replacementToken = await service.issueCsrfToken(sessionToken);
  assert.equal(typeof replacementToken, "string", "active session should receive a replacement CSRF token");
  assert.notEqual(replacementToken, originalToken, "replacement CSRF token must be fresh");

  releaseSelect();
  assert.equal(await pendingOldConsumer, false,
    "a consumer holding an old token hash must not clear a newly rotated CSRF token");
  assert.equal(await service.consumeCsrfToken(sessionToken, replacementToken), true,
    "the replacement CSRF token must remain valid after the stale consumer loses the race");

  const persisted = await pool.query(
    "SELECT csrf_token_hash FROM app_sessions WHERE token_hash=$1",
    [ (await import("node:crypto")).createHash("sha256").update(sessionToken, "utf8").digest("hex") ]
  );
  assert.equal(persisted.rows.length, 1, "the active session should remain persisted");
  assert.equal(persisted.rows[0].csrf_token_hash, null,
    "the replacement token should be cleared only by its successful consumer");

  process.stdout.write("Actual PostgreSQL CSRF rotation race checks passed.\\n");
} finally {
  releaseSelect();
  await pool.query("DELETE FROM app_users WHERE id=$1", [userId]).catch(() => {});
  await pool.end();
}
