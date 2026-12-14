import test from "node:test";
import assert from "node:assert/strict";
import { validateProductionConfig, createProductionRuntime } from "./production-runtime.mjs";
const key = Buffer.alloc(32, 7).toString("base64");
const env = {
  APP_ORIGIN: "https://app.example.test",
  OIDC_ISSUER: "https://identity.example.test",
  OIDC_AUDIENCE: "ai-team-control-center",
  DATABASE_URL: "postgresql://user:password@localhost:5432/app",
  VAULT_MASTER_KEY: key,
  PORT: "3456"
};
test("validates required production configuration without returning secrets in security metadata", () => {
  const config = validateProductionConfig(env);
  assert.equal(config.appOrigin, env.APP_ORIGIN);
  assert.equal(config.port, 3456);
  assert.equal(config.vaultMasterKey, key);
  assert.throws(() => validateProductionConfig({ ...env, APP_ORIGIN: "http://app.example.test" }), /HTTPS/);
  assert.throws(() => validateProductionConfig({ ...env, VAULT_MASTER_KEY: "bad" }), /VAULT_MASTER_KEY/);
  assert.throws(() => validateProductionConfig({ ...env, DATABASE_URL: "https://db.example.test" }), /PostgreSQL/);
});
test("requires real injected database, session verifier, and TLS verifier", () => {
  assert.throws(() => createProductionRuntime({ env }), /PostgreSQL pool/);
  const pool = { async query() { return { rows: [] }; } };
  assert.throws(() => createProductionRuntime({ env, pool }), /session verifier/);
  assert.throws(() => createProductionRuntime({ env, pool, verifySession() {} }), /TLS transport verifier/);
});
test("does not expose database URL or vault master key on the runtime object", () => {
  const pool = { async query() { return { rows: [] }; } };
  const runtime = createProductionRuntime({
    env, pool, verifySession: async () => ({ issuer: env.OIDC_ISSUER, subject: "sub-1", audience: env.OIDC_AUDIENCE }),
    isSecureRequest: () => true, fetchImpl: async () => ({ ok: true, json: async () => ({ data: [] }) })
  });
  assert.equal("vaultMasterKey" in runtime.security, false);
  assert.equal("databaseUrl" in runtime.security, false);
});
