import test from "node:test";
import assert from "node:assert/strict";
import { createReadinessCheck } from "./runtime-readiness.mjs";

const allReady = { oidc: true, sessions: true, vault: true, providerGateway: true, rateLimiter: true, tlsVerifier: true };
test("readiness succeeds only when required dependencies and database are available", async () => {
  const check = createReadinessCheck({ pool: { async query(sql) { assert.equal(sql, "SELECT 1 AS ready"); return { rows: [{ ready: 1 }] }; } }, requiredDependencies: allReady });
  assert.equal(await check(), true);
});
test("readiness fails closed when a required security dependency is missing", async () => {
  let queried = false;
  const check = createReadinessCheck({ pool: { async query() { queried = true; return { rows: [{ ready: 1 }] }; } }, requiredDependencies: { ...allReady, rateLimiter: false } });
  assert.equal(await check(), false);
  assert.equal(queried, false);
});
test("readiness fails closed when database query fails or returns an unexpected result", async () => {
  const unavailable = createReadinessCheck({ pool: { async query() { throw new Error("private database detail"); } }, requiredDependencies: allReady });
  const malformed = createReadinessCheck({ pool: { async query() { return { rows: [] }; } }, requiredDependencies: allReady });
  assert.equal(await unavailable(), false);
  assert.equal(await malformed(), false);
});
test("requires a query-capable PostgreSQL pool", () => {
  assert.throws(() => createReadinessCheck({ pool: null }), /PostgreSQL query pool/);
});
