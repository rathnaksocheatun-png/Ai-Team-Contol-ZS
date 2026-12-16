import test from "node:test";
import assert from "node:assert/strict";
import { createStagingRuntime } from "./staging-runtime.mjs";

const key = Buffer.alloc(32, 9).toString("base64");
const makeEnv = overrides => ({
  NODE_ENV: "staging",
  STAGING_ENVIRONMENT_ID: "preview-staging-02",
  APP_ORIGIN: "https://staging.example.test",
  DATABASE_URL: "postgresql://stage_user:stage-password@db.example.test:5432/app_staging?sslmode=verify-full",
  OIDC_ISSUER: "https://identity.example.test",
  OIDC_REDIRECT_URI: "https://staging.example.test/auth/callback",
  OIDC_CLIENT_ID: "staging-client",
  OIDC_CLIENT_SECRET: "a-staging-client-secret-long-enough",
  OIDC_AUDIENCE: "ai-team-control-staging",
  VAULT_MASTER_KEY: key,
  PORT: "3457",
  ...overrides
});
const dependencies = () => ({
  pool: {
    async query(sql) {
      if (sql.includes("pg_stat_ssl")) return { rows: [{ database_name: "app_staging", tls_enabled: true }] };
      if (sql.includes("SELECT 1")) return { rows: [{ ready: 1 }] };
      return { rows: [] };
    }
  },
  oidcAdapter: {
    buildAuthorizationUrl: parameters => {
      const url = new URL("https://identity.example.test/authorize");
      url.searchParams.set("client_id", "staging-client");
      url.searchParams.set("response_type", "code");
      for (const [key, value] of Object.entries(parameters)) url.searchParams.set(key, value);
      return url.href;
    },
    completeAuthorizationCode: async input => {
      assert.equal(input.expectedState, new URL(input.currentUrl).searchParams.get("state"));
      assert.equal(input.expectedNonce.length >= 32, true);
      return {
        iss: input.issuer, aud: input.clientId, nonce: input.expectedNonce,
        sub: "staging-subject", iat: Math.floor(Date.now() / 1000) - 10,
        exp: Math.floor(Date.now() / 1000) + 3600
      };
    }
  },
  isSecureRequest: () => true,
  authRateLimiter: async () => true
});


test("staging creates its OIDC adapter only after verifying the isolated TLS database", async () => {
  const base = dependencies();
  const originalQuery = base.pool.query;
  const order = [];
  base.pool.query = async sql => {
    if (sql.includes("pg_stat_ssl")) order.push("database-verified");
    return originalQuery(sql);
  };
  let factoryInput;
  const adapter = base.oidcAdapter;
  const runtime = await createStagingRuntime({
    env: makeEnv(),
    ...base,
    oidcAdapter: undefined,
    oidcAdapterFactory: async input => {
      order.push("oidc-discovery");
      factoryInput = input;
      return adapter;
    }
  });
  assert.deepEqual(order, ["database-verified", "oidc-discovery"]);
  assert.deepEqual(factoryInput, {
    issuer: "https://identity.example.test/",
    clientId: "staging-client",
    clientSecret: "a-staging-client-secret-long-enough",
    redirectUri: "https://staging.example.test/auth/callback"
  });
  await runtime.close();
});

test("rejects production mode and never weakens the production environment boundary", async () => {
  await assert.rejects(
    createStagingRuntime({ env: makeEnv({ NODE_ENV: "production" }), ...dependencies() }),
    /NODE_ENV must be staging/
  );
});

test("requires all trusted runtime adapters and a connected pool", async () => {
  await assert.rejects(createStagingRuntime({ env: makeEnv() }), /connected staging PostgreSQL pool/);
  const base = dependencies();
  await assert.rejects(createStagingRuntime({
    env: makeEnv(), ...base, oidcAdapter: undefined, oidcAdapterFactory: null
  }), /maintained OIDC adapter factory/);
  await assert.rejects(createStagingRuntime({
    env: makeEnv(), ...base, isSecureRequest: undefined
  }), /TLS transport verifier/);
  await assert.rejects(createStagingRuntime({
    env: makeEnv(), ...base, authRateLimiter: undefined
  }), /shared authentication rate limiter/);
});

test("rejects a pool connected to a different database even when the URL is labelled staging", async () => {
  const base = dependencies();
  base.pool.query = async () => ({ rows: [{ database_name: "app_production", tls_enabled: true }] });
  await assert.rejects(
    createStagingRuntime({ env: makeEnv(), ...base }),
    /must match the staging database and use TLS/
  );
});

test("rejects a staging-named database connection without PostgreSQL TLS", async () => {
  const base = dependencies();
  base.pool.query = async () => ({ rows: [{ database_name: "app_staging", tls_enabled: false }] });
  await assert.rejects(createStagingRuntime({ env: makeEnv(), ...base }), /must match the staging database and use TLS/);
});

test("composes staging login, session, CSRF, health, and readiness without privileged integrations", async () => {
  const runtime = await createStagingRuntime({ env: makeEnv(), ...dependencies() });
  assert.equal(typeof runtime.server.listen, "function");
  assert.equal(typeof runtime.stores.sessionService.verify, "function");
  assert.equal(typeof runtime.stores.transactionStore.consume, "function");
  assert.deepEqual({
    githubWritesEnabled: runtime.security.githubWritesEnabled,
    githubWriteApprovalApiEnabled: runtime.security.githubWriteApprovalApiEnabled,
    executionWorkerEnabled: runtime.security.executionWorkerEnabled,
    providerExecutionEnabled: runtime.security.providerExecutionEnabled,
    mergeEnabled: runtime.security.mergeEnabled,
    deploymentEnabled: runtime.security.deploymentEnabled
  }, {
    githubWritesEnabled: false,
    githubWriteApprovalApiEnabled: false,
    executionWorkerEnabled: false,
    providerExecutionEnabled: false,
    mergeEnabled: false,
    deploymentEnabled: false
  });
  assert.equal("databaseUrl" in runtime.security, false);
  assert.equal("oidcClientSecret" in runtime.security, false);
  assert.equal("vaultMasterKey" in runtime.security, false);

  await new Promise(resolve => runtime.server.listen(0, "127.0.0.1", resolve));
  const baseUrl = "http://127.0.0.1:" + runtime.server.address().port;
  try {
    const ready = await fetch(baseUrl + "/readyz");
    assert.equal(ready.status, 200);
    assert.deepEqual(await ready.json(), { status: "ready" });
    const status = await fetch(baseUrl + "/auth/status");
    assert.equal(status.status, 200);
    assert.deepEqual(await status.json(), { authenticated: false });
    const providers = await fetch(baseUrl + "/api/providers");
    assert.equal(providers.status, 503);
  } finally {
    await runtime.close();
  }
});

test("session status rejects rows with a mismatched issuer or audience", async () => {
  const base = dependencies();
  let sessionRow = null;
  const originalQuery = base.pool.query;
  base.pool.query = async sql => {
    if (sql.includes("SELECT issuer,subject,audience,issued_at,expires_at")) {
      return { rows: sessionRow ? [sessionRow] : [] };
    }
    return originalQuery(sql);
  };
  const runtime = await createStagingRuntime({ env: makeEnv(), ...base });
  await new Promise(resolve => runtime.server.listen(0, "127.0.0.1", resolve));
  const url = "http://127.0.0.1:" + runtime.server.address().port + "/auth/status";
  const now = Math.floor(Date.now() / 1000);
  const cookie = "__Host-ai-team-session=" + "A".repeat(43);
  try {
    for (const mismatch of [
      { issuer: "https://untrusted.example/", audience: "ai-team-control-staging" },
      { issuer: "https://identity.example.test/", audience: "wrong-audience" }
    ]) {
      sessionRow = {
        issuer: mismatch.issuer, subject: "member-1", audience: mismatch.audience,
        issued_at: now - 10, expires_at: now + 300
      };
      const response = await fetch(url, { headers: { cookie } });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { authenticated: false });
    }
  } finally {
    await runtime.close();
  }
});

test("readiness fails closed when PostgreSQL becomes unavailable", async () => {
  const base = dependencies();
  const runtime = await createStagingRuntime({ env: makeEnv(), ...base });
  base.pool.query = async () => { throw new Error("database unavailable"); };
  await new Promise(resolve => runtime.server.listen(0, "127.0.0.1", resolve));
  try {
    const response = await fetch("http://127.0.0.1:" + runtime.server.address().port + "/readyz");
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { status: "not_ready" });
  } finally {
    await runtime.close();
  }
});

test("rejects malformed OIDC, key, and session settings", async () => {
  const base = dependencies();
  for (const env of [
    makeEnv({ OIDC_ISSUER: "http://identity.example.test" }),
    makeEnv({ OIDC_REDIRECT_URI: "https://user:pass@staging.example.test/callback" }),
    makeEnv({ OIDC_CLIENT_SECRET: "short" }),
    makeEnv({ VAULT_MASTER_KEY: "not-a-key" }),
    makeEnv({ SESSION_LIFETIME_SECONDS: "299" })
  ]) {
    await assert.rejects(createStagingRuntime({ env, ...base }));
  }
});


test("shutdown before listen is safe and permanently closes the runtime lifecycle", async () => {
  const runtime = await createStagingRuntime({ env: makeEnv(), ...dependencies() });
  await runtime.close();
  await runtime.close();
  assert.throws(() => runtime.listen(), /only be started once before shutdown/);
});

test("concurrent shutdown calls share one graceful HTTP server close", async () => {
  const runtime = await createStagingRuntime({ env: makeEnv(), ...dependencies() });
  await new Promise(resolve => runtime.server.listen(0, "127.0.0.1", resolve));
  const first = runtime.close();
  const second = runtime.close();
  assert.equal(first, second);
  await Promise.all([first, second]);
  assert.equal(runtime.server.listening, false);
  assert.throws(() => runtime.listen(), /only be started once before shutdown/);
});
