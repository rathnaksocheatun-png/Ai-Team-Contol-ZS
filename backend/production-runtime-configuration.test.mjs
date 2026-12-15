import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { inspectProductionRuntimeConfiguration } from "./production-runtime-configuration.mjs";

function validEnv() {
  return {
    NODE_ENV: "production",
    APP_ORIGIN: "https://app.example.test",
    DATABASE_URL: "postgresql://app_user:placeholder-password@db.example.test:5432/app",
    VAULT_MASTER_KEY: randomBytes(32).toString("base64"),
    OIDC_AUTHORIZATION_ENDPOINT: "https://identity.example.test/authorize",
    OIDC_REDIRECT_URI: "https://app.example.test/auth/callback",
    OIDC_AUDIENCE: "ai-team-control-center",
    OIDC_ISSUER: "https://identity.example.test/",
    OIDC_CLIENT_ID: "example-client-id",
    OIDC_CLIENT_SECRET: "example-client-secret-long-enough",
    ADMIN_OIDC_SUBJECT: "admin-subject"
  };
}

test("production configuration accepts valid placeholders and returns no secret values", () => {
  const env = validEnv();
  const report = inspectProductionRuntimeConfiguration(env);
  assert.equal(report.configured, true);
  assert.deepEqual(report.missing, []);
  assert.deepEqual(report.invalid, []);
  const serialized = JSON.stringify(report);
  for (const name of ["DATABASE_URL", "VAULT_MASTER_KEY", "OIDC_CLIENT_SECRET"]) {
    assert.equal(serialized.includes(env[name]), false);
  }
});

test("missing required values are reported by name only", () => {
  const report = inspectProductionRuntimeConfiguration({ NODE_ENV: "production" });
  assert.equal(report.configured, false);
  assert.deepEqual(report.missing, [
    "APP_ORIGIN", "DATABASE_URL", "VAULT_MASTER_KEY", "OIDC_ISSUER",
    "OIDC_AUTHORIZATION_ENDPOINT", "OIDC_REDIRECT_URI", "OIDC_CLIENT_ID",
    "OIDC_CLIENT_SECRET", "OIDC_AUDIENCE", "ADMIN_OIDC_SUBJECT"
  ]);
});

test("insecure app origins and OIDC issuers are rejected", () => {
  const env = validEnv();
  env.APP_ORIGIN = "http://app.example.test";
  env.OIDC_ISSUER = "http://identity.example.test";
  const report = inspectProductionRuntimeConfiguration(env);
  assert.equal(report.configured, false);
  assert.ok(report.invalid.includes("APP_ORIGIN"));
  assert.ok(report.invalid.includes("OIDC_ISSUER"));
});

test("database URL must use a PostgreSQL scheme", () => {
  const env = validEnv();
  env.DATABASE_URL = "https://db.example.test";
  assert.ok(inspectProductionRuntimeConfiguration(env).invalid.includes("DATABASE_URL"));
});

test("vault key must be canonical base64 for exactly 32 bytes", () => {
  const env = validEnv();
  env.VAULT_MASTER_KEY = randomBytes(16).toString("base64");
  assert.ok(inspectProductionRuntimeConfiguration(env).invalid.includes("VAULT_MASTER_KEY"));
});

test("production mode is required and app origin must be an origin, not a URL path", () => {
  const env = validEnv();
  env.NODE_ENV = "development";
  env.APP_ORIGIN = "https://app.example.test/dashboard";
  const report = inspectProductionRuntimeConfiguration(env);
  assert.ok(report.invalid.includes("NODE_ENV"));
  assert.ok(report.invalid.includes("APP_ORIGIN"));
});

test("report is immutable and does not expose raw environment configuration", () => {
  const report = inspectProductionRuntimeConfiguration(validEnv());
  assert.equal(Object.isFrozen(report), true);
  assert.equal(Object.isFrozen(report.missing), true);
  assert.equal("values" in report, false);
  assert.equal("secrets" in report, false);
});

test("single admin subject is required, bounded, and never exposed", () => {
  const env = validEnv();
  const report = inspectProductionRuntimeConfiguration(env);
  assert.equal(report.configured, true);
  assert.equal(JSON.stringify(report).includes(env.ADMIN_OIDC_SUBJECT), false);
  env.ADMIN_OIDC_SUBJECT = "x".repeat(256);
  assert.ok(inspectProductionRuntimeConfiguration(env).invalid.includes("ADMIN_OIDC_SUBJECT"));
});

test("unlimited registration requires only one protected Admin identity", () => {
  const env = validEnv();
  assert.deepEqual(inspectProductionRuntimeConfiguration(env).invalid, []);
  assert.equal(JSON.stringify(inspectProductionRuntimeConfiguration(env)).includes("admin-subject"), false);
});

test("preflight uses the same OIDC endpoint and audience names as production runtime", () => {
  const env = validEnv();
  delete env.OIDC_AUTHORIZATION_ENDPOINT;
  delete env.OIDC_REDIRECT_URI;
  delete env.OIDC_AUDIENCE;
  env.SESSION_AUDIENCE = "legacy-name";
  const report = inspectProductionRuntimeConfiguration(env);
  assert.deepEqual(report.missing, ["OIDC_AUTHORIZATION_ENDPOINT", "OIDC_REDIRECT_URI", "OIDC_AUDIENCE"]);
  assert.equal(report.configured, false);
});

test("preflight rejects malformed OIDC endpoints and client secrets", () => {
  const env = validEnv();
  env.OIDC_AUTHORIZATION_ENDPOINT = "http://identity.example.test/authorize";
  env.OIDC_REDIRECT_URI = "javascript:alert(1)";
  env.OIDC_CLIENT_SECRET = "short";
  const report = inspectProductionRuntimeConfiguration(env);
  assert.ok(report.invalid.includes("OIDC_AUTHORIZATION_ENDPOINT"));
  assert.ok(report.invalid.includes("OIDC_REDIRECT_URI"));
  assert.ok(report.invalid.includes("OIDC_CLIENT_SECRET"));
});

test("preflight never returns any OIDC subject or credential value", () => {
  const env = validEnv();
  const report = inspectProductionRuntimeConfiguration(env);
  const serialized = JSON.stringify(report);
  for (const key of ["OIDC_CLIENT_SECRET", "ADMIN_OIDC_SUBJECT"]) {
    assert.equal(serialized.includes(env[key]), false);
  }
});


test("preflight rejects URL fragments to match production runtime validation", () => {
  const env = validEnv();
  env.OIDC_ISSUER = "https://identity.example.test/#fragment";
  env.OIDC_AUTHORIZATION_ENDPOINT = "https://identity.example.test/authorize#fragment";
  env.OIDC_REDIRECT_URI = "https://app.example.test/auth/callback#fragment";
  const report = inspectProductionRuntimeConfiguration(env);
  assert.ok(report.invalid.includes("OIDC_ISSUER"));
  assert.ok(report.invalid.includes("OIDC_AUTHORIZATION_ENDPOINT"));
  assert.ok(report.invalid.includes("OIDC_REDIRECT_URI"));
  assert.equal(report.configured, false);
});


test("preflight matches runtime trimming rules for OIDC secrets and admin subject", () => {
 const env = validEnv();
 env.OIDC_CLIENT_SECRET = " " + "x".repeat(14) + " ";
 assert.ok(inspectProductionRuntimeConfiguration(env).invalid.includes("OIDC_CLIENT_SECRET"));
 env.OIDC_CLIENT_SECRET = " " + "x".repeat(16) + " ";
 assert.ok(!inspectProductionRuntimeConfiguration(env).invalid.includes("OIDC_CLIENT_SECRET"));
 env.ADMIN_OIDC_SUBJECT = " admin-subject ";
 assert.ok(inspectProductionRuntimeConfiguration(env).invalid.includes("ADMIN_OIDC_SUBJECT"));
 env.ADMIN_OIDC_SUBJECT = "admin-subject";
 assert.ok(!inspectProductionRuntimeConfiguration(env).invalid.includes("ADMIN_OIDC_SUBJECT"));
});


test("preflight applies runtime defaults when optional limits are absent or null", () => {
  const env = validEnv();
  assert.deepEqual(inspectProductionRuntimeConfiguration(env).invalid, []);
  assert.deepEqual(inspectProductionRuntimeConfiguration({
    ...env, PORT: null, SESSION_LIFETIME_SECONDS: null
  }).invalid, []);
});

test("preflight accepts optional runtime limit boundaries and trimmed decimal strings", () => {
  const env = validEnv();
  for (const [PORT, SESSION_LIFETIME_SECONDS] of [
    ["1", "300"],
    ["65535", "86400"],
    [" 3000 ", " 43200 "]
  ]) {
    const report = inspectProductionRuntimeConfiguration({ ...env, PORT, SESSION_LIFETIME_SECONDS });
    assert.equal(report.invalid.includes("PORT"), false);
    assert.equal(report.invalid.includes("SESSION_LIFETIME_SECONDS"), false);
  }
});

test("preflight rejects malformed, empty, non-string, unsafe, and out-of-range runtime limits", () => {
  const env = validEnv();
  for (const PORT of ["", "3456oops", "3.5", "0", "65536", "9".repeat(400), 3000]) {
    assert.ok(
      inspectProductionRuntimeConfiguration({ ...env, PORT }).invalid.includes("PORT"),
      "PORT should be rejected: " + String(PORT)
    );
  }
  for (const SESSION_LIFETIME_SECONDS of ["", "3600seconds", "300.5", "299", "86401", "9".repeat(400), 43200]) {
    assert.ok(
      inspectProductionRuntimeConfiguration({ ...env, SESSION_LIFETIME_SECONDS }).invalid.includes("SESSION_LIFETIME_SECONDS"),
      "SESSION_LIFETIME_SECONDS should be rejected: " + String(SESSION_LIFETIME_SECONDS)
    );
  }
});


test("preflight preserves nullish HOST defaults and accepts runtime string host values", () => {
  const env = validEnv();
  for (const HOST of [undefined, null, "", "0.0.0.0", "127.0.0.1", "::1", "localhost"]) {
    const candidate = { ...env };
    if (HOST !== undefined) candidate.HOST = HOST;
    assert.equal(
      inspectProductionRuntimeConfiguration(candidate).invalid.includes("HOST"),
      false,
      "HOST string should remain accepted: " + String(HOST)
    );
  }
});

test("preflight rejects non-string HOST values that runtime would pass to the listener", () => {
  const env = validEnv();
  for (const HOST of [0, 3000, false, {}, []]) {
    assert.ok(
      inspectProductionRuntimeConfiguration({ ...env, HOST }).invalid.includes("HOST"),
      "HOST should be rejected: " + String(HOST)
    );
  }
});


test("preflight preserves disabled optional GitHub App configuration", () => {
  const env = validEnv();
  for (const GITHUB_APP_SLUG of [undefined, null, ""]) {
    const candidate = { ...env };
    if (GITHUB_APP_SLUG !== undefined) candidate.GITHUB_APP_SLUG = GITHUB_APP_SLUG;
    assert.equal(
      inspectProductionRuntimeConfiguration(candidate).invalid.includes("GITHUB_APP_SLUG"),
      false
    );
  }
});

test("preflight accepts GitHub App slugs matching the runtime adapter grammar", () => {
  const env = validEnv();
  for (const GITHUB_APP_SLUG of ["a", "my-app", "0", "a".repeat(39), "a" + "b-".repeat(18) + "b"]) {
    assert.equal(
      inspectProductionRuntimeConfiguration({ ...env, GITHUB_APP_SLUG }).invalid.includes("GITHUB_APP_SLUG"),
      false,
      "GitHub App slug should be accepted: " + GITHUB_APP_SLUG
    );
  }
});

test("preflight rejects truthy GitHub App slugs that runtime adapter rejects", () => {
  const env = validEnv();
  for (const GITHUB_APP_SLUG of [
    "A", "-app", "app-", "app_name", "app name", "a".repeat(40), 123, true, {}, []
  ]) {
    assert.ok(
      inspectProductionRuntimeConfiguration({ ...env, GITHUB_APP_SLUG }).invalid.includes("GITHUB_APP_SLUG"),
      "GitHub App slug should be rejected: " + String(GITHUB_APP_SLUG)
    );
  }
});
