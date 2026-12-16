import test from "node:test";
import assert from "node:assert/strict";
import { validateStagingEnvironment } from "./staging-environment-policy.mjs";

const validEnv = () => ({
  NODE_ENV: "staging",
  STAGING_ENVIRONMENT_ID: "preview-staging-01",
  APP_ORIGIN: "https://staging.example.test",
  DATABASE_URL: "postgresql://staging_user:example-password@db.example.test:5432/app_staging?sslmode=verify-full"
});

test("accepts a separately named TLS PostgreSQL staging environment", () => {
  const config = validateStagingEnvironment(validEnv());
  assert.equal(config.environmentId, "preview-staging-01");
  assert.equal(config.appOrigin, "https://staging.example.test");
  assert.equal(config.databaseName, "app_staging");
  assert.equal(config.githubWritesEnabled, false);
  assert.equal(config.githubWriteApprovalApiEnabled, false);
  assert.equal(config.executionWorkerEnabled, false);
  assert.equal(config.providerExecutionEnabled, false);
  assert.equal(config.mergeEnabled, false);
  assert.equal(config.deploymentEnabled, false);
  assert.equal("databaseUrl" in config, false);
});

test("rejects production mode", () => {
  assert.throws(() => validateStagingEnvironment({
    ...validEnv(), NODE_ENV: "production"
  }), /NODE_ENV must be staging/);
});

test("rejects a database without an explicit staging marker", () => {
  assert.throws(() => validateStagingEnvironment({
    ...validEnv(),
    DATABASE_URL: "postgresql://staging_user:example-password@db.example.test:5432/app?sslmode=verify-full"
  }), /database name must contain a separate staging marker/);
});

test("rejects PostgreSQL URLs without full TLS certificate and hostname verification", () => {
  for (const sslMode of ["require", "verify-ca", "disable"]) {
    assert.throws(() => validateStagingEnvironment({
      ...validEnv(),
      DATABASE_URL: "postgresql://staging_user:example-password@db.example.test:5432/app_staging?sslmode=" + sslMode
    }), /exactly one sslmode=verify-full/);
  }
  assert.throws(() => validateStagingEnvironment({
    ...validEnv(),
    DATABASE_URL: "postgresql://staging_user:example-password@db.example.test:5432/app_staging"
  }), /exactly one sslmode=verify-full/);
});

test("rejects ambiguous duplicate PostgreSQL sslmode parameters", () => {
  assert.throws(() => validateStagingEnvironment({
    ...validEnv(),
    DATABASE_URL: "postgresql://staging_user:example-password@db.example.test:5432/app_staging?sslmode=verify-full&sslmode=require"
  }), /exactly one sslmode=verify-full/);
});

test("rejects unsafe or non-HTTPS application origins", () => {
  for (const APP_ORIGIN of [
    "http://staging.example.test",
    "https://staging.example.test/app",
    "https://user:pass@staging.example.test",
    "https://localhost"
  ]) {
    assert.throws(() => validateStagingEnvironment({
      ...validEnv(), APP_ORIGIN
    }), /APP_ORIGIN must be a public HTTPS origin/);
  }
});

test("rejects every capability flag if it is enabled", () => {
  for (const key of [
    "GITHUB_WRITES_ENABLED",
    "GITHUB_WRITE_APPROVAL_API_ENABLED",
    "EXECUTION_WORKER_ENABLED",
    "PROVIDER_EXECUTION_ENABLED",
    "MERGE_ENABLED",
    "DEPLOYMENT_ENABLED"
  ]) {
    assert.throws(() => validateStagingEnvironment({
      ...validEnv(), [key]: "true"
    }), new RegExp(key + " must remain disabled"));
  }
});

test("rejects malformed staging identifiers and unexpected flag values", () => {
  assert.throws(() => validateStagingEnvironment({
    ...validEnv(), STAGING_ENVIRONMENT_ID: "Production"
  }), /lowercase, URL-safe/);
  assert.throws(() => validateStagingEnvironment({
    ...validEnv(), MERGE_ENABLED: "yes"
  }), /MERGE_ENABLED must be unset, false, or 0/);
});
